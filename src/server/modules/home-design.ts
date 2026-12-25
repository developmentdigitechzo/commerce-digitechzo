/**
 * Homepage design: draft, preview, publish, version history and rollback (Growth Studio phases B and C).
 *
 * Authorization: editing the draft needs `storefront.design`; publishing and rolling back need `storefront.publish`.
 * The store is always resolved through the tenant-scoped getStore (another tenant's id is `not_found`).
 * The DRAFT is never returned by the public readers: `getPublishedHome` reads only the version row that
 * `published_version` points to. Every publish and rollback writes a new immutable version row and an audit row.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { brandProfiles, storeHomeDesigns, storeHomeVersions, type Store, type StoreHomeVersion } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { composeHome, sectionVisibility, withMissingSections, type Visibility } from "@/lib/design/compose";
import { validateHomeConfig } from "@/lib/design/config";
import { getPack, listPacks, suggestPack } from "@/lib/design/registry";
import { internalTarget } from "@/lib/design/link";
import { canonicalJson } from "@/lib/design/canonical";
import type { DataSummary, DesignPack, HomeConfig, SectionType } from "@/lib/design/types";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { loadHomeData, summarize, type HomeData } from "./home-data";
import { getStore } from "./stores";
import { getPublicTheme, listPublicPages, listPublicProducts } from "./storefront";

const MAX_VERSIONS_SHOWN = 20;

async function nativeStore(db: Db, ctx: TenantContext, storeId: string, action: "storefront.design" | "storefront.publish"): Promise<Store> {
  authorize(ctx, action);
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Only DigiTechzo stores have a storefront.");
  return store;
}

const stable = canonicalJson;

/** Copy of a config where unknown/removed pieces cannot break rendering. Returns null when the stored JSON is unusable. */
function readConfig(raw: unknown): { config: HomeConfig; pack: DesignPack } | null {
  const v = validateHomeConfig(raw);
  return v.ok ? { config: v.config, pack: v.pack } : null;
}

/* ------------------------------------------------------------ public reads */

/** What shoppers see: the published version only. Never the draft. */
export async function getPublishedHome(db: Db, store: Pick<Store, "id" | "tenantId">): Promise<{ config: HomeConfig; pack: DesignPack; version: number } | null> {
  const [d] = await db
    .select({ published: storeHomeDesigns.publishedVersion })
    .from(storeHomeDesigns)
    .where(and(eq(storeHomeDesigns.tenantId, store.tenantId), eq(storeHomeDesigns.storeId, store.id)))
    .limit(1);
  if (!d || d.published === null) return null;
  const [v] = await db
    .select({ config: storeHomeVersions.config })
    .from(storeHomeVersions)
    .where(and(eq(storeHomeVersions.tenantId, store.tenantId), eq(storeHomeVersions.storeId, store.id), eq(storeHomeVersions.version, d.published)))
    .limit(1);
  const ok = v ? readConfig(v.config) : null;
  return ok ? { ...ok, version: d.published } : null;
}

/**
 * Merchant preview source. ONLY called from the authenticated preview route (the store was resolved with
 * getStore): the saved draft if there is one, else what is live, else null (old homepage).
 */
export async function getPreviewHome(db: Db, store: Pick<Store, "id" | "tenantId">): Promise<{ config: HomeConfig; pack: DesignPack; version: number | null } | null> {
  const [d] = await db
    .select()
    .from(storeHomeDesigns)
    .where(and(eq(storeHomeDesigns.tenantId, store.tenantId), eq(storeHomeDesigns.storeId, store.id)))
    .limit(1);
  if (d) {
    const ok = readConfig(d.draft);
    if (ok) return { ...ok, version: null };
  }
  const live = await getPublishedHome(db, store);
  return live ? { ...live } : null;
}

/* ----------------------------------------------------------- admin view */

export interface ChoiceOption {
  slug: string;
  name: string;
}

export interface SectionState {
  key: SectionType;
  visibility: Visibility;
}

export interface HomeDesignAdminView {
  store: Store;
  packs: DesignPack[];
  suggestedPackId: string | null;
  /** False until the merchant creates a draft design. */
  hasDraft: boolean;
  pack: DesignPack | null;
  draft: HomeConfig | null;
  draftUpdatedAt: Date | null;
  published: { version: number; config: HomeConfig; createdAt: Date } | null;
  /** True when the saved draft differs from what is live (or nothing is live yet). */
  unpublishedChanges: boolean;
  versions: { version: number; action: string; restoredFrom: number | null; packId: string; createdAt: Date; isLive: boolean }[];
  summary: DataSummary;
  states: SectionState[];
  products: ChoiceOption[];
  categories: ChoiceOption[];
  /** Published content pages a button can point to. */
  pages: { slug: string; title: string }[];
  canPublish: boolean;
}

async function industryOf(db: Db, store: Store): Promise<string | null> {
  const [b] = await db
    .select({ industry: brandProfiles.industry })
    .from(brandProfiles)
    .where(and(eq(brandProfiles.tenantId, store.tenantId), eq(brandProfiles.storeId, store.id)))
    .limit(1);
  return b?.industry ?? null;
}

export async function getHomeDesignAdminView(db: Db, ctx: TenantContext, storeId: string): Promise<HomeDesignAdminView> {
  const store = await nativeStore(db, ctx, storeId, "storefront.design");
  const [row] = await db
    .select()
    .from(storeHomeDesigns)
    .where(and(eq(storeHomeDesigns.tenantId, ctx.tenantId), eq(storeHomeDesigns.storeId, store.id)))
    .limit(1);
  const draftOk = row ? readConfig(row.draft) : null;
  const pack = draftOk?.pack ?? null;
  const draft = draftOk ? withMissingSections(draftOk.config, draftOk.pack) : null;

  const vrows = await db
    .select()
    .from(storeHomeVersions)
    .where(and(eq(storeHomeVersions.tenantId, ctx.tenantId), eq(storeHomeVersions.storeId, store.id)))
    .orderBy(desc(storeHomeVersions.version))
    .limit(MAX_VERSIONS_SHOWN);
  const live = row?.publishedVersion ?? null;
  const liveRow = live === null ? null : vrows.find((v) => v.version === live) ?? null;
  const published = liveRow ? { version: liveRow.version, config: liveRow.config, createdAt: liveRow.createdAt } : null;

  const data = await loadHomeData(db, store, pack ?? listPacks()[0]!, draft);
  const summary = summarize(data);
  const states = (draft?.sections ?? []).map((s) => ({ key: s.key, visibility: sectionVisibility(s, summary) }));
  const [prodPage, industry, pages] = await Promise.all([listPublicProducts(db, store, { pageSize: 48, sort: "name" }), industryOf(db, store), listPublicPages(db, store)]);

  return {
    store,
    packs: listPacks(),
    suggestedPackId: suggestPack(industry)?.id ?? null,
    hasDraft: Boolean(draft),
    pack,
    draft,
    draftUpdatedAt: row?.draftUpdatedAt ?? null,
    published,
    unpublishedChanges: draft ? !published || stable(draft) !== stable(withMissingSections(published.config, getPack(published.config.packId) ?? draftOk!.pack)) : false,
    versions: vrows.map((v) => ({ version: v.version, action: v.action, restoredFrom: v.restoredFrom, packId: v.packId, createdAt: v.createdAt, isLive: v.version === live })),
    summary,
    states,
    products: prodPage.items.map((p) => ({ slug: p.slug, name: p.name })),
    categories: data.categories.map((c) => ({ slug: c.slug, name: c.name })),
    pages,
    canPublish: ctx.role === "owner" || ctx.role === "admin",
  };
}

/* ------------------------------------------------------------- mutations */

async function composeFor(db: Db, store: Store, pack: DesignPack): Promise<HomeConfig> {
  const [data, theme] = await Promise.all([loadHomeData(db, store, pack, null), getPublicTheme(db, store)]);
  return composeHome(pack, summarize(data), { storeName: store.name, tagline: theme.tagline });
}

async function upsertDraft(db: Db, ctx: TenantContext, store: Store, config: HomeConfig): Promise<void> {
  const values = { packId: config.packId, draft: config, draftUpdatedBy: ctx.userId, draftUpdatedAt: new Date(), updatedAt: new Date() };
  await db
    .insert(storeHomeDesigns)
    .values({ tenantId: ctx.tenantId, storeId: store.id, ...values })
    .onConflictDoUpdate({ target: storeHomeDesigns.storeId, set: values, setWhere: eq(storeHomeDesigns.tenantId, ctx.tenantId) });
}

/** Creates (or recreates) the draft from a pack with automatic composition from the store's real data. */
export async function composeHomeDraft(db: Db, ctx: TenantContext, storeId: string, packId: string): Promise<HomeConfig> {
  const store = await nativeStore(db, ctx, storeId, "storefront.design");
  const pack = getPack(packId);
  if (!pack) throw new DomainError("validation", "Please correct the highlighted fields.", { packId: "Choose a design pack from the list." });
  const config = await composeFor(db, store, pack);
  await upsertDraft(db, ctx, store, config);
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: store.id,
    actorType: "user",
    actorId: ctx.userId,
    action: "storefront.home_draft_composed",
    targetType: "store",
    targetId: store.id,
    summary: { packId: pack.id, packVersion: pack.version },
  });
  return config;
}

/** Referenced products and categories must exist in THIS store and be visible to shoppers today. */
async function checkReferences(db: Db, store: Store, config: HomeConfig): Promise<Record<string, string>> {
  const errors: Record<string, string> = {};
  const productSlugs = [...new Set(config.sections.flatMap((s) => s.content.productSlugs ?? []))];
  const categorySlugs = [...new Set(config.sections.flatMap((s) => s.content.categorySlugs ?? []))];
  const okProducts = new Set(productSlugs.length === 0 ? [] : (await listPublicProducts(db, store, { slugs: productSlugs, pageSize: 48 })).items.map((p) => p.slug));
  const data = categorySlugs.length === 0 ? null : await loadHomeData(db, store, getPack(config.packId)!, null);
  const okCategories = new Set((data?.categories ?? []).map((c) => c.slug));
  const pageSlugs = new Set((await listPublicPages(db, store)).map((p) => p.slug));
  const destProducts = [...new Set(config.sections.map((s) => internalTarget(s.content.ctaHref ?? "")).flatMap((t) => (t?.kind === "product" ? [t.slug] : [])))];
  const okDest = new Set(destProducts.length === 0 ? [] : (await listPublicProducts(db, store, { slugs: destProducts, pageSize: 48 })).items.map((p) => p.slug));
  const catNames = new Set((data?.categories ?? (await loadHomeData(db, store, getPack(config.packId)!, null)).categories).map((c) => c.slug));
  config.sections.forEach((s, i) => {
    const t = internalTarget(s.content.ctaHref ?? "");
    if (t?.kind === "page" && !pageSlugs.has(t.slug)) errors[`sections.${i}.ctaHref`] = "That page is not published, so the button would lead nowhere.";
    if (t?.kind === "product" && !okDest.has(t.slug)) errors[`sections.${i}.ctaHref`] = "That product is not for sale, so the button would lead nowhere.";
    if (t?.kind === "shop" && t.category && !catNames.has(t.category)) errors[`sections.${i}.ctaHref`] = "That category has no products for sale, so the button would lead nowhere.";
    if (s.content.productSlugs?.some((p) => !okProducts.has(p))) errors[`sections.${i}.productSlugs`] = "One of the chosen products is not for sale any more. Remove it.";
    if (s.content.categorySlugs?.some((c) => !okCategories.has(c))) errors[`sections.${i}.categorySlugs`] = "One of the chosen categories has no products for sale. Remove it.";
  });
  return errors;
}

export async function saveHomeDraft(db: Db, ctx: TenantContext, storeId: string, raw: unknown): Promise<HomeConfig> {
  const store = await nativeStore(db, ctx, storeId, "storefront.design");
  const v = validateHomeConfig(raw);
  if (!v.ok) throw new DomainError("validation", "Please correct the highlighted fields.", v.errors);
  const refErrors = await checkReferences(db, store, v.config);
  if (Object.keys(refErrors).length > 0) throw new DomainError("validation", "Please correct the highlighted fields.", refErrors);
  await upsertDraft(db, ctx, store, v.config);
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: store.id,
    actorType: "user",
    actorId: ctx.userId,
    action: "storefront.home_draft_saved",
    targetType: "store",
    targetId: store.id,
    summary: { packId: v.config.packId, sections: v.config.sections.filter((s) => s.visible).length },
  });
  return v.config;
}

async function writeVersion(
  db: Db,
  ctx: TenantContext,
  store: Store,
  config: HomeConfig,
  action: "publish" | "rollback",
  restoredFrom: number | null,
): Promise<number> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    // Lock the per-store design row so two concurrent publishes cannot pick the same version number.
    const [row] = await t
      .select({ id: storeHomeDesigns.id, publishedVersion: storeHomeDesigns.publishedVersion })
      .from(storeHomeDesigns)
      .where(and(eq(storeHomeDesigns.tenantId, ctx.tenantId), eq(storeHomeDesigns.storeId, store.id)))
      .for("update")
      .limit(1);
    if (!row) throw new DomainError("validation", "Create a draft design first.");
    if (action === "publish" && row.publishedVersion !== null) {
      // Checked again UNDER the lock so a double click cannot write two identical versions.
      const [live] = await t
        .select({ config: storeHomeVersions.config })
        .from(storeHomeVersions)
        .where(and(eq(storeHomeVersions.tenantId, ctx.tenantId), eq(storeHomeVersions.storeId, store.id), eq(storeHomeVersions.version, row.publishedVersion)))
        .limit(1);
      if (live && stable(live.config) === stable(config)) throw new DomainError("conflict", "The draft is the same as what is already live. Nothing new to publish.");
    }
    const [max] = await t
      .select({ v: sql<number>`coalesce(max(${storeHomeVersions.version}), 0)`.mapWith(Number) })
      .from(storeHomeVersions)
      .where(and(eq(storeHomeVersions.tenantId, ctx.tenantId), eq(storeHomeVersions.storeId, store.id)));
    const version = (max?.v ?? 0) + 1;
    await t.insert(storeHomeVersions).values({
      tenantId: ctx.tenantId,
      storeId: store.id,
      version,
      packId: config.packId,
      packVersion: config.packVersion,
      config,
      action,
      restoredFrom,
      createdBy: ctx.userId,
    });
    const set = { publishedVersion: version, updatedAt: new Date(), ...(action === "rollback" ? { packId: config.packId, draft: config, draftUpdatedBy: ctx.userId, draftUpdatedAt: new Date() } : {}) };
    await t.update(storeHomeDesigns).set(set).where(and(eq(storeHomeDesigns.tenantId, ctx.tenantId), eq(storeHomeDesigns.storeId, store.id)));
    await recordAudit(t, {
      tenantId: ctx.tenantId,
      storeId: store.id,
      actorType: "user",
      actorId: ctx.userId,
      action: action === "publish" ? "storefront.home_published" : "storefront.home_rolled_back",
      targetType: "store",
      targetId: store.id,
      summary: { version, packId: config.packId, ...(restoredFrom !== null ? { restoredFrom } : {}) },
    });
    return version;
  });
}

/** Makes the SAVED draft live as a new version. Unsaved edits in the browser are never published. */
export async function publishHome(db: Db, ctx: TenantContext, storeId: string): Promise<{ version: number }> {
  const store = await nativeStore(db, ctx, storeId, "storefront.publish");
  const [row] = await db
    .select()
    .from(storeHomeDesigns)
    .where(and(eq(storeHomeDesigns.tenantId, ctx.tenantId), eq(storeHomeDesigns.storeId, store.id)))
    .limit(1);
  if (!row) throw new DomainError("validation", "Create and save a draft design before publishing.");
  const v = validateHomeConfig(row.draft);
  if (!v.ok) throw new DomainError("validation", "The saved draft is no longer valid. Open the editor, fix it and save.", v.errors);
  const refErrors = await checkReferences(db, store, v.config);
  if (Object.keys(refErrors).length > 0) throw new DomainError("validation", "The draft uses products or categories that are no longer for sale. Fix them and save before publishing.", refErrors);
  if (row.publishedVersion !== null) {
    const [live] = await db
      .select({ config: storeHomeVersions.config })
      .from(storeHomeVersions)
      .where(and(eq(storeHomeVersions.tenantId, ctx.tenantId), eq(storeHomeVersions.storeId, store.id), eq(storeHomeVersions.version, row.publishedVersion)))
      .limit(1);
    if (live && stable(live.config) === stable(v.config)) throw new DomainError("conflict", "The draft is the same as what is already live. Nothing new to publish.");
  }
  return { version: await writeVersion(db, ctx, store, v.config, "publish", null) };
}

/** Restores an earlier version as a NEW live version (history is never rewritten) and resets the draft to it. */
export async function rollbackHome(db: Db, ctx: TenantContext, storeId: string, toVersion: number): Promise<{ version: number }> {
  const store = await nativeStore(db, ctx, storeId, "storefront.publish");
  if (!Number.isInteger(toVersion) || toVersion < 1 || toVersion > 2_000_000_000) throw new DomainError("not_found", "That version does not exist.");
  const [target]: StoreHomeVersion[] = await db
    .select()
    .from(storeHomeVersions)
    .where(and(eq(storeHomeVersions.tenantId, ctx.tenantId), eq(storeHomeVersions.storeId, store.id), eq(storeHomeVersions.version, toVersion)))
    .limit(1);
  if (!target) throw new DomainError("not_found", "That version does not exist.");
  const v = validateHomeConfig(target.config);
  if (!v.ok) throw new DomainError("conflict", "That version cannot be restored because its design pack is no longer available.");
  // A restored version may mention products that were archived since: rendering skips them, so this does not block.
  return { version: await writeVersion(db, ctx, store, v.config, "rollback", toVersion) };
}

/** Test/support helper: ids of versions for a store, oldest first. */
export async function listVersionNumbers(db: Db, ctx: TenantContext, storeId: string): Promise<number[]> {
  const store = await nativeStore(db, ctx, storeId, "storefront.design");
  const rows = await db
    .select({ v: storeHomeVersions.version })
    .from(storeHomeVersions)
    .where(and(eq(storeHomeVersions.tenantId, ctx.tenantId), eq(storeHomeVersions.storeId, store.id), inArray(storeHomeVersions.action, ["publish", "rollback"])))
    .orderBy(asc(storeHomeVersions.version));
  return rows.map((r) => r.v);
}

export type { HomeData };
