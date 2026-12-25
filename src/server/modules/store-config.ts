/**
 * Store configuration service: capabilities, template preview / apply, version history and rollback.
 *
 * Reading needs store.read; changing needs template.manage. Every query is scoped by ctx.tenantId and a
 * store of another tenant behaves exactly like a missing one. Versions are append-only; a rollback writes a
 * new version. Applying never calls an AI provider and never activates automations, payments or messages.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { categories, storeCapabilities, storeConfigVersions, storeCommerceSettings, users, type Store, type StoreConfigVersion } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { CAPABILITIES, type CapabilityDef } from "./capabilities";
import { DomainError } from "./errors";
import { ensureCommerceSettings } from "./order-settings";
import { isUniqueViolation } from "./order-core";
import { getStore } from "./stores";
import { TemplateError, toSnapshot, type ResolvedTemplate } from "./template-pack";
import { builtInPacks, resolveBuiltIn, selectableTemplateIds } from "./template-packs";
import { planChange, diffCounts, type ChangePlan } from "./template-plan";
import { baseSnapshot, insertVersion, latestVersion, loadLiveState, recordInitialConfigVersion } from "./template-provision";
import { type ApplyMode, type ConfigDiff, type StoreConfigSnapshot } from "./template-types";
import { zodFieldErrors } from "./validation";

export { isCapabilityEnabled } from "./template-provision";

const asDb = (tx: unknown): Db => tx as Db;

const applySchema = z.object({
  templateId: z.string().trim().min(1).max(60),
  mode: z.enum(["additive", "override"]).default("additive"),
  /** The version number the merchant looked at (0 = none). Guards against applying a stale preview. */
  expectedVersion: z.number().int().min(0).max(1_000_000),
});
export type ApplyTemplateInput = z.input<typeof applySchema>;
const previewSchema = applySchema.omit({ expectedVersion: true });
const rollbackSchema = z.object({ version: z.number().int().min(1).max(1_000_000), expectedVersion: z.number().int().min(0).max(1_000_000) });
export type RollbackInput = z.input<typeof rollbackSchema>;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(r.error));
  return r.data;
}

async function nativeStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Templates apply to stores created in DigiTechzo. A connected store keeps its own setup.");
  return store;
}

function resolveSelectable(templateId: string): ResolvedTemplate {
  if (!selectableTemplateIds().includes(templateId)) throw new DomainError("not_found", "Template not found.");
  try {
    return resolveBuiltIn(templateId);
  } catch (e) {
    if (e instanceof TemplateError) throw new DomainError("unavailable", "This template is not available right now.");
    throw e;
  }
}

/* ------------------------------------------------------------------ read */

export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  version: number;
  onboarding: ResolvedTemplate["onboarding"];
  suggestions: ResolvedTemplate["suggestions"];
  capabilities: { available: number; planned: number };
  categories: string[];
  attributes: string[];
  optionAxes: string[];
  plannedCapabilities: string[];
  automationRecipes: ResolvedTemplate["automationRecipes"];
  /** True when this is the template of the active version. */
  active: boolean;
}

export interface CapabilityView extends CapabilityDef {
  /** available + enabled in this store. Always false for planned capabilities. */
  enabled: boolean;
  /** The active template lists it as wanted but it is not built. */
  wantedByTemplate: boolean;
}

export interface VersionSummary {
  version: number;
  templateId: string;
  templateName: string;
  templateVersion: number;
  source: StoreConfigVersion["source"];
  mode: string;
  rolledBackTo: number | null;
  appliedByName: string | null;
  createdAt: Date;
  counts: ReturnType<typeof diffCounts>;
  active: boolean;
}

export interface TemplateOverview {
  storeId: string;
  /** Version number of the active configuration; 0 when none was recorded yet. */
  currentVersion: number;
  activeTemplateId: string;
  activeTemplateName: string;
  capabilities: CapabilityView[];
  templates: TemplateSummary[];
  history: VersionSummary[];
}

const templateName = (id: string): string => builtInPacks().get(id)?.name ?? id;

function summarize(t: ResolvedTemplate, activeId: string): TemplateSummary {
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    version: t.version,
    onboarding: t.onboarding,
    suggestions: t.suggestions,
    capabilities: { available: t.capabilities.length, planned: t.plannedCapabilities.length },
    categories: t.categories.map((c) => c.name),
    attributes: t.attributes.map((a) => a.label),
    optionAxes: t.optionAxes.map((a) => a.label),
    plannedCapabilities: t.plannedCapabilities,
    automationRecipes: t.automationRecipes,
    active: t.id === activeId,
  };
}

/**
 * Default core capabilities work in every native store, and a store configured before a capability was built has no row
 * for it (or a template-written "off" row after a rollback). Showing "Off" there would be untrue. A merchant's own choice wins.
 */
function isOn(c: CapabilityDef, row: { enabled: boolean; source: "template" | "merchant" } | undefined, activeTemplate: ReadonlySet<string>): boolean {
  if (c.defaultEnabled && row?.source !== "merchant") return true;
  return row?.enabled ?? activeTemplate.has(c.key);
}

export async function getTemplateOverview(db: Db, ctx: TenantContext, storeId: string): Promise<TemplateOverview> {
  authorize(ctx, "store.read");
  const store = await nativeStore(db, ctx, storeId);
  const latest = await latestVersion(db, ctx.tenantId, store.id);
  const snap = latest?.snapshot ?? baseSnapshot();
  const live = await loadLiveState(db, ctx.tenantId, store.id);
  const planned = new Set(snap.plannedCapabilities);
  const byTemplate = new Set(builtInPacks().has(snap.templateId) ? resolveBuiltIn(snap.templateId).capabilities : []);
  const capabilities: CapabilityView[] = CAPABILITIES.map((c) => ({
    ...c,
    enabled: c.status === "available" && isOn(c, live.capabilities.get(c.key), byTemplate),
    wantedByTemplate: c.status === "planned" && planned.has(c.key),
  }));

  const versions = await db
    .select({ v: storeConfigVersions, userName: users.name })
    .from(storeConfigVersions)
    .leftJoin(users, eq(users.id, storeConfigVersions.appliedBy))
    .where(and(eq(storeConfigVersions.tenantId, ctx.tenantId), eq(storeConfigVersions.storeId, store.id)))
    .orderBy(desc(storeConfigVersions.version))
    .limit(50);
  const activeNo = latest?.version ?? 0;
  const history: VersionSummary[] = versions.map(({ v, userName }) => ({
    version: v.version,
    templateId: v.templateId,
    templateName: templateName(v.templateId),
    templateVersion: v.templateVersion,
    source: v.source as VersionSummary["source"],
    mode: v.mode,
    rolledBackTo: v.rolledBackTo,
    appliedByName: userName ?? null,
    createdAt: v.createdAt,
    counts: diffCounts(v.diff),
    active: v.version === activeNo,
  }));

  return {
    storeId: store.id,
    currentVersion: activeNo,
    activeTemplateId: snap.templateId,
    activeTemplateName: templateName(snap.templateId),
    capabilities,
    templates: selectableTemplateIds().map((id) => summarize(resolveBuiltIn(id), snap.templateId)),
    history,
  };
}

/* ------------------------------------------------------- plan (shared) */

interface Loaded {
  store: Store;
  latest: StoreConfigVersion | null;
  current: StoreConfigSnapshot;
  live: Awaited<ReturnType<typeof loadLiveState>>;
}

/** Reads everything needed to plan. When no version exists yet it plans against the virtual Base version 1. */
async function load(db: Db, ctx: TenantContext, storeId: string): Promise<Loaded> {
  const store = await nativeStore(db, ctx, storeId);
  const latest = await latestVersion(db, ctx.tenantId, store.id);
  const live = await loadLiveState(db, ctx.tenantId, store.id);
  const current = latest?.snapshot ?? baseSnapshot();
  if (!latest) {
    for (const k of current.capabilities) if (!live.capabilities.has(k)) (live.capabilities as Map<string, { enabled: boolean; source: "template" }>).set(k, { enabled: true, source: "template" });
  }
  return { store, latest, current, live };
}

export interface ChangePreview {
  fromVersion: number;
  /** What the version number will be if applied. */
  nextVersion: number;
  template: { id: string; name: string; version: number };
  diff: ConfigDiff;
  counts: ReturnType<typeof diffCounts>;
  hasChanges: boolean;
}

function toPreview(l: Loaded, plan: ChangePlan, template: ChangePreview["template"]): ChangePreview {
  const from = l.latest?.version ?? 0;
  return { fromVersion: from, nextVersion: (from === 0 ? 1 : from) + 1, template, diff: plan.diff, counts: diffCounts(plan.diff), hasChanges: plan.hasChanges };
}

/** Preview: reads only, writes nothing. */
export async function previewTemplate(db: Db, ctx: TenantContext, storeId: string, input: z.input<typeof previewSchema>): Promise<ChangePreview> {
  authorize(ctx, "template.manage");
  const data = parse(previewSchema, input);
  const target = resolveSelectable(data.templateId);
  const l = await load(db, ctx, storeId);
  const plan = planChange(l.current, toSnapshot(target), l.live, data.mode);
  return toPreview(l, plan, { id: target.id, name: target.name, version: target.version });
}

async function loadRollbackTarget(db: Db, ctx: TenantContext, storeId: string, version: number): Promise<StoreConfigVersion> {
  const [row] = await db
    .select()
    .from(storeConfigVersions)
    .where(and(eq(storeConfigVersions.tenantId, ctx.tenantId), eq(storeConfigVersions.storeId, storeId), eq(storeConfigVersions.version, version)))
    .limit(1);
  if (!row) throw new DomainError("not_found", "Version not found.");
  return row;
}

export async function previewRollback(db: Db, ctx: TenantContext, storeId: string, input: { version: number }): Promise<ChangePreview> {
  authorize(ctx, "template.manage");
  const data = parse(rollbackSchema.pick({ version: true }), input);
  const l = await load(db, ctx, storeId);
  const target = await loadRollbackTarget(db, ctx, l.store.id, data.version);
  if (l.latest && target.version === l.latest.version) throw new DomainError("validation", "That version is already active.", { version: "That version is already active." });
  const plan = planChange(l.current, target.snapshot, l.live, "rollback");
  return toPreview(l, plan, { id: target.templateId, name: templateName(target.templateId), version: target.templateVersion });
}

/* ------------------------------------------------------------- write */

async function writePlan(tx: Db, ctx: TenantContext, store: Store, plan: ChangePlan, meta: {
  fromVersion: number;
  source: "apply" | "rollback";
  mode: ApplyMode;
  rolledBackTo?: number;
}): Promise<{ version: number; diff: ConfigDiff; counts: ReturnType<typeof diffCounts> }> {
  const { tenantId } = ctx;
  // One application-clock timestamp for the settings write and the version row (see loadLiveState).
  const at = new Date();
  for (const w of plan.writes.capabilities) {
    await tx
      .insert(storeCapabilities)
      .values({ tenantId, storeId: store.id, capabilityKey: w.key, enabled: w.enabled, source: "template" })
      .onConflictDoUpdate({ target: [storeCapabilities.storeId, storeCapabilities.capabilityKey], set: { enabled: w.enabled, source: "template", updatedAt: new Date() } });
  }
  if (plan.writes.categoriesCreate.length) {
    await tx
      .insert(categories)
      .values(plan.writes.categoriesCreate.map((c) => ({ tenantId, storeId: store.id, name: c.name, slug: c.slug })))
      .onConflictDoNothing({ target: [categories.storeId, categories.slug] });
  }
  if (plan.writes.categoriesArchive.length) {
    await tx
      .update(categories)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(categories.tenantId, tenantId), eq(categories.storeId, store.id), inArray(categories.id, plan.writes.categoriesArchive.map((a) => a.id))));
  }
  if (plan.writes.settings.taxInclusive !== undefined) {
    await ensureCommerceSettings(tx, tenantId, store.id);
    await tx
      .update(storeCommerceSettings)
      .set({ taxInclusive: plan.writes.settings.taxInclusive, updatedAt: at })
      .where(and(eq(storeCommerceSettings.tenantId, tenantId), eq(storeCommerceSettings.storeId, store.id)));
  }
  const version = meta.fromVersion + 1;
  await insertVersion(tx, store, { version, source: meta.source, mode: meta.mode, snapshot: plan.snapshot, diff: plan.diff, appliedBy: ctx.userId, rolledBackTo: meta.rolledBackTo, at });
  const counts = diffCounts(plan.diff);
  await recordAudit(tx, {
    tenantId,
    storeId: store.id,
    actorType: "user",
    actorId: ctx.userId,
    action: meta.source === "rollback" ? "template.rolled_back" : "template.applied",
    targetType: "store",
    targetId: store.id,
    summary: { templateId: plan.snapshot.templateId, templateVersion: plan.snapshot.templateVersion, mode: meta.mode, fromVersion: meta.fromVersion, toVersion: version, rolledBackTo: meta.rolledBackTo ?? null, ...counts },
  });
  return { version, diff: plan.diff, counts };
}

async function runChange(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  expectedVersion: number,
  planFor: (l: Loaded, tx: Db) => Promise<{ plan: ChangePlan; mode: ApplyMode; source: "apply" | "rollback"; rolledBackTo?: number }>,
) {
  try {
    return await db.transaction(async (rawTx) => {
      const tx = asDb(rawTx);
      const store = await nativeStore(tx, ctx, storeId);
      const before = await latestVersion(tx, ctx.tenantId, store.id);
      if ((before?.version ?? 0) !== expectedVersion) {
        throw new DomainError("conflict", "This store's configuration changed since you opened the preview. Reload and review the preview again.");
      }
      // Stores created before versioning existed get their Base version 1 first, then this change is version 2.
      if (!before) await recordInitialConfigVersion(tx, store, ctx.userId);
      const l = await load(tx, ctx, storeId);
      const { plan, mode, source, rolledBackTo } = await planFor(l, tx);
      if (!plan.hasChanges) throw new DomainError("validation", "Nothing to change: this store already has everything in this configuration.");
      return writePlan(tx, ctx, store, plan, { fromVersion: l.latest!.version, source, mode, rolledBackTo });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "This store's configuration changed at the same moment. Reload and try again.");
    throw e;
  }
}

/** Apply a template. Default mode adds only what is missing; "override" must be chosen explicitly. */
export async function applyTemplate(db: Db, ctx: TenantContext, storeId: string, input: ApplyTemplateInput) {
  authorize(ctx, "template.manage");
  const data = parse(applySchema, input);
  const target = resolveSelectable(data.templateId);
  return runChange(db, ctx, storeId, data.expectedVersion, async (l) => ({
    plan: planChange(l.current, toSnapshot(target), l.live, data.mode),
    mode: data.mode,
    source: "apply" as const,
  }));
}

/** Restore the configuration of an earlier version as a NEW version. History is never rewritten. */
export async function rollbackToVersion(db: Db, ctx: TenantContext, storeId: string, input: RollbackInput) {
  authorize(ctx, "template.manage");
  const data = parse(rollbackSchema, input);
  return runChange(db, ctx, storeId, data.expectedVersion, async (l, tx) => {
    const target = await loadRollbackTarget(tx, ctx, l.store.id, data.version);
    if (target.version === l.latest!.version) throw new DomainError("validation", "That version is already active.", { version: "That version is already active." });
    return { plan: planChange(l.current, target.snapshot, l.live, "rollback"), mode: "rollback" as const, source: "rollback" as const, rolledBackTo: target.version };
  });
}


