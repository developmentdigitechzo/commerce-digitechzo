/**
 * Brand knowledge profile (Growth Studio Phase G).
 * One profile per store, loaded strictly by ctx.tenantId + storeId (another tenant's store is `not_found`).
 * Every save appends an immutable version row so changes are auditable and revertable.
 * Nothing here calls an AI provider. `buildAiBrandContext` only prepares the minimum, redacted,
 * size-capped context that a later, approved AI flow may send through the AI gateway.
 */
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { brandProfileVersions, brandProfiles, categories, products, type BrandProfileRow, type BrandProfileVersionRow } from "@/server/db/schema";
import { redact } from "@/server/ai/redact";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import {
  BRAND_FIELD_KEYS,
  BRAND_VOICES,
  CONTENT_LANGUAGE_CODES,
  CONTROL_ANY,
  CONTROL_EXCEPT_NEWLINE,
  LIMITS,
  brandProfileCompleteness,
  checkTextAgainstClaims,
  emptyBrandContent,
  looksLikeHtml,
  normalizeClaim,
  normalizeHexColour,
  type BrandProfileContent,
} from "@/lib/brand-profile";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { getStore } from "./stores";
import { zodFieldErrors } from "./validation";

export { brandProfileCompleteness, checkTextAgainstClaims };
export type { BrandProfileContent };

/* ------------------------------------------------------------ validation */

const NO_HTML = "Plain text only: remove tags, scripts and links that run code.";

/** Trimmed text; control characters are rejected (a NUL would make Postgres throw), HTML is rejected. */
function text(max: number, label: string, opts: { multiline?: boolean } = {}) {
  const control = opts.multiline ? CONTROL_EXCEPT_NEWLINE : CONTROL_ANY;
  return z
    .string({ error: `${label} must be text.` })
    .trim()
    .max(max, `${label} can be at most ${max} characters.`)
    .refine((v) => !control.test(v), "Remove special control characters.")
    .refine((v) => !looksLikeHtml(v), NO_HTML);
}

const claimList = (label: string) =>
  z
    .array(
      z
        .string({ error: "Each claim must be text." })
        .transform(normalizeClaim)
        .pipe(
          z
            .string()
            .min(LIMITS.claimMin, `Each claim needs at least ${LIMITS.claimMin} characters.`)
            .max(LIMITS.claimMax, `Each claim can be at most ${LIMITS.claimMax} characters.`)
            .refine((v) => !CONTROL_ANY.test(v), "Remove special control characters.")
            .refine((v) => !looksLikeHtml(v), NO_HTML),
        ),
      { error: `${label} must be a list.` },
    )
    .max(LIMITS.claims, `You can keep at most ${LIMITS.claims} ${label.toLowerCase()}.`)
    .transform((a) => {
      const seen = new Set<string>();
      return a.filter((c) => {
        const k = c.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    });

const colourList = z
  .array(
    z
      .string({ error: "Each colour must be text." })
      .transform((v, ctx) => {
        const n = normalizeHexColour(v);
        if (!n) {
          ctx.addIssue({ code: "custom", message: `"${v.slice(0, 20)}" is not a valid colour. Use six digits like #1a2b3c.` });
          return z.NEVER;
        }
        return n;
      }),
    { error: "Colours must be a list." },
  )
  .max(LIMITS.colours, `You can keep at most ${LIMITS.colours} colours.`)
  .transform((a) => Array.from(new Set(a)));

export const brandProfileInput = z
  .object({
    brandName: text(LIMITS.brandName, "Brand name"),
    description: text(LIMITS.description, "Description", { multiline: true }),
    industry: text(LIMITS.industry, "Industry")
      .nullish()
      .transform((v) => (v ? v : null)),
    voice: z
      .union([z.enum(BRAND_VOICES, { error: "Choose one of the listed brand voices." }), z.literal(""), z.null()])
      .nullish()
      .transform((v) => (v ? v : null)),
    toneNote: text(LIMITS.toneNote, "Tone note", { multiline: true }),
    targetAudience: text(LIMITS.targetAudience, "Target audience", { multiline: true }),
    contentLanguage: z
      .string()
      .trim()
      .toLowerCase()
      .refine((v) => CONTENT_LANGUAGE_CODES.includes(v), "Choose one of the listed languages."),
    marketingObjectives: text(LIMITS.marketingObjectives, "Marketing goals", { multiline: true }),
    brandColours: colourList,
    visualStyle: text(LIMITS.visualStyle, "Visual style", { multiline: true }),
    promotionalPreferences: text(LIMITS.promotionalPreferences, "Promotion preferences", { multiline: true }),
    approvedClaims: claimList("Approved claims"),
    prohibitedClaims: claimList("Prohibited claims"),
    regulatedCategory: z.boolean({ error: "Choose yes or no." }),
    logoNote: text(LIMITS.logoNote, "Logo description", { multiline: true }),
    /** Optimistic concurrency: the version the editor started from (0 = nothing saved yet). */
    expectedVersion: z.number().int().min(0).optional(),
  })
  .refine(
    (v) => {
      const banned = new Set(v.prohibitedClaims.map((c) => c.toLowerCase()));
      return !v.approvedClaims.some((c) => banned.has(c.toLowerCase()));
    },
    { path: ["approvedClaims"], message: "A claim cannot be both approved and prohibited." },
  );
export type BrandProfileInput = z.input<typeof brandProfileInput>;

function parseInput(input: unknown) {
  const r = brandProfileInput.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(r.error));
  const { expectedVersion, ...content } = r.data;
  return { content: content as BrandProfileContent, expectedVersion };
}

/* ------------------------------------------------------------- mapping */

function rowToContent(row: BrandProfileRow | { [K in keyof BrandProfileContent]: unknown }): BrandProfileContent {
  const r = row as Record<string, unknown>;
  const voice = BRAND_VOICES.find((v) => v === r.voice) ?? null;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    brandName: String(r.brandName ?? ""),
    description: String(r.description ?? ""),
    industry: typeof r.industry === "string" && r.industry ? r.industry : null,
    voice,
    toneNote: String(r.toneNote ?? ""),
    targetAudience: String(r.targetAudience ?? ""),
    contentLanguage: CONTENT_LANGUAGE_CODES.includes(String(r.contentLanguage)) ? String(r.contentLanguage) : "en",
    marketingObjectives: String(r.marketingObjectives ?? ""),
    brandColours: strs(r.brandColours),
    visualStyle: String(r.visualStyle ?? ""),
    promotionalPreferences: String(r.promotionalPreferences ?? ""),
    approvedClaims: strs(r.approvedClaims),
    prohibitedClaims: strs(r.prohibitedClaims),
    regulatedCategory: r.regulatedCategory === true,
    logoNote: String(r.logoNote ?? ""),
  };
}

const diffFields = (a: BrandProfileContent, b: BrandProfileContent): string[] =>
  BRAND_FIELD_KEYS.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));

export interface BrandProfileView {
  storeId: string;
  /** False when nothing has been saved yet; `content` is then the empty default and nothing was written. */
  saved: boolean;
  version: number;
  updatedAt: Date | null;
  content: BrandProfileContent;
}

export interface BrandVersionSummary {
  version: number;
  action: "save" | "revert";
  revertedFromVersion: number | null;
  changedFields: string[];
  createdBy: string | null;
  createdAt: Date;
}

/* ------------------------------------------------------------- reads */

export async function getBrandProfile(db: Db, ctx: TenantContext, storeId: string): Promise<BrandProfileView> {
  authorize(ctx, "brand.read");
  const store = await getStore(db, ctx, storeId);
  const [row] = await db
    .select()
    .from(brandProfiles)
    .where(and(eq(brandProfiles.tenantId, ctx.tenantId), eq(brandProfiles.storeId, store.id)))
    .limit(1);
  if (!row) return { storeId: store.id, saved: false, version: 0, updatedAt: null, content: emptyBrandContent() };
  return { storeId: store.id, saved: true, version: row.version, updatedAt: row.updatedAt, content: rowToContent(row) };
}

export async function listBrandVersions(db: Db, ctx: TenantContext, storeId: string, opts: { limit?: number } = {}): Promise<BrandVersionSummary[]> {
  authorize(ctx, "brand.read");
  const store = await getStore(db, ctx, storeId);
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 30), 1), 100);
  const rows = await db
    .select()
    .from(brandProfileVersions)
    .where(and(eq(brandProfileVersions.tenantId, ctx.tenantId), eq(brandProfileVersions.storeId, store.id)))
    .orderBy(desc(brandProfileVersions.version))
    .limit(limit);
  return rows.map(toSummary);
}

const toSummary = (r: BrandProfileVersionRow): BrandVersionSummary => ({
  version: r.version,
  action: r.action === "revert" ? "revert" : "save",
  revertedFromVersion: r.revertedFromVersion,
  changedFields: r.changedFields,
  createdBy: r.createdBy,
  createdAt: r.createdAt,
});

/** Content of one saved version, for the "what did this version contain" preview. */
export async function getBrandVersionContent(db: Db, ctx: TenantContext, storeId: string, version: number): Promise<BrandProfileContent> {
  authorize(ctx, "brand.read");
  const store = await getStore(db, ctx, storeId);
  const row = await loadVersion(db, ctx.tenantId, store.id, version);
  return rowToContent(row.snapshot as never);
}

async function loadVersion(db: Pick<Db, "select">, tenantId: string, storeId: string, version: number): Promise<BrandProfileVersionRow> {
  if (!Number.isInteger(version) || version < 1) throw new DomainError("not_found", "Version not found.");
  const [row] = await db
    .select()
    .from(brandProfileVersions)
    .where(and(eq(brandProfileVersions.tenantId, tenantId), eq(brandProfileVersions.storeId, storeId), eq(brandProfileVersions.version, version)))
    .limit(1);
  if (!row) throw new DomainError("not_found", "Version not found.");
  return row;
}

/* ------------------------------------------------------------- writes */

const conflict = () =>
  new DomainError("conflict", "Someone else changed this brand profile while you were editing. Reload the page to see the latest version, then apply your changes again.");

export interface SaveResult {
  version: number;
  /** False when the submitted content equals what is already saved (no new version is created). */
  changed: boolean;
  changedFields: string[];
}

export async function upsertBrandProfile(db: Db, ctx: TenantContext, storeId: string, input: BrandProfileInput): Promise<SaveResult> {
  authorize(ctx, "brand.manage");
  const store = await getStore(db, ctx, storeId);
  const { content, expectedVersion } = parseInput(input);
  return db.transaction(async (tx) => writeProfile(tx as unknown as Db, ctx, store.id, content, { action: "save", expectedVersion }));
}

export async function revertBrandVersion(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  version: number,
  opts: { expectedVersion?: number } = {},
): Promise<SaveResult> {
  authorize(ctx, "brand.manage");
  const store = await getStore(db, ctx, storeId);
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const target = await loadVersion(t, ctx.tenantId, store.id, version);
    // Re-validate the stored snapshot so an old or edited row can never write something the rules forbid today.
    const { content } = parseInput({ ...rowToContent(target.snapshot as never) });
    return writeProfile(t, ctx, store.id, content, { action: "revert", expectedVersion: opts.expectedVersion, revertedFrom: version });
  });
}

async function writeProfile(
  tx: Db,
  ctx: TenantContext,
  storeId: string,
  content: BrandProfileContent,
  opts: { action: "save" | "revert"; expectedVersion?: number; revertedFrom?: number },
): Promise<SaveResult> {
  const [existing] = await tx
    .select()
    .from(brandProfiles)
    .where(and(eq(brandProfiles.tenantId, ctx.tenantId), eq(brandProfiles.storeId, storeId)))
    .limit(1);
  const currentVersion = existing?.version ?? 0;
  if (opts.expectedVersion !== undefined && opts.expectedVersion !== currentVersion) throw conflict();

  const before = existing ? rowToContent(existing) : emptyBrandContent();
  const changedFields = diffFields(before, content);
  if (existing && changedFields.length === 0) {
    if (opts.action === "revert") throw new DomainError("validation", "That version is already what is saved now.");
    return { version: existing.version, changed: false, changedFields: [] };
  }
  const next = currentVersion + 1;
  const now = new Date();
  if (existing) {
    const updated = await tx
      .update(brandProfiles)
      .set({ ...content, version: next, updatedBy: ctx.userId, updatedAt: now })
      .where(and(eq(brandProfiles.tenantId, ctx.tenantId), eq(brandProfiles.storeId, storeId), eq(brandProfiles.version, existing.version)))
      .returning({ id: brandProfiles.id });
    if (updated.length === 0) throw conflict();
  } else {
    const inserted = await tx
      .insert(brandProfiles)
      .values({ ...content, tenantId: ctx.tenantId, storeId, version: 1, createdBy: ctx.userId, updatedBy: ctx.userId })
      .onConflictDoNothing({ target: brandProfiles.storeId })
      .returning({ id: brandProfiles.id });
    if (inserted.length === 0) throw conflict();
  }
  await tx.insert(brandProfileVersions).values({
    tenantId: ctx.tenantId,
    storeId,
    version: next,
    action: opts.action,
    revertedFromVersion: opts.revertedFrom ?? null,
    changedFields,
    snapshot: content as unknown as Record<string, unknown>,
    createdBy: ctx.userId,
  });
  await recordAudit(tx, {
    tenantId: ctx.tenantId,
    storeId,
    actorType: "user",
    actorId: ctx.userId,
    action: opts.action === "revert" ? "brand.profile_reverted" : "brand.profile_saved",
    targetType: "brand_profile",
    targetId: storeId,
    // Field names and version numbers only; never the free text itself.
    summary: { version: next, changedFields, ...(opts.revertedFrom ? { revertedFromVersion: opts.revertedFrom } : {}) },
  });
  return { version: next, changed: true, changedFields };
}

/* ------------------------------------------------------- AI context */

export const AI_CONTEXT_MAX_PRODUCTS = 20;
/** Hard ceiling on the rendered context text so a profile can never bloat a prompt. */
export const AI_CONTEXT_MAX_CHARS = 6000;
const PRODUCT_DESC_MAX = 160;

export interface AiBrandContext {
  /** False when the merchant has not saved a profile; the context then only lists products. */
  profileSaved: boolean;
  profileVersion: number;
  brand: {
    name: string;
    description: string;
    industry: string | null;
    voice: string | null;
    toneNote: string;
    targetAudience: string;
    language: string;
    marketingObjectives: string;
    visualStyle: string;
    promotionalPreferences: string;
    colours: string[];
    approvedClaims: string[];
    prohibitedClaims: string[];
    regulatedCategory: boolean;
  };
  /** Name, category and a short description only. Never prices, stock, customers or orders. */
  products: { name: string; category: string | null; shortDescription: string }[];
  /** Prompt-ready text built from the redacted fields above. */
  text: string;
  /** Number of secrets/card numbers removed from the fields by the redaction step. */
  redactions: number;
  truncated: boolean;
}

/** Contact details never belong in a prompt: strip emails and phone-like numbers from merchant text. */
export function scrubContactDetails(s: string): string {
  return s
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[contact removed]")
    .replace(/(?<![\p{L}\p{N}])\+?\d[\d\s().-]{7,}\d(?![\p{L}\p{N}])/gu, "[contact removed]");
}

export async function buildAiBrandContext(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  opts: { maxProducts?: number; includeProducts?: boolean } = {},
): Promise<AiBrandContext> {
  authorize(ctx, "brand.read");
  const store = await getStore(db, ctx, storeId); // tenant-scoped: another tenant's store is not_found
  const profile = await getBrandProfile(db, ctx, store.id);
  const c = profile.content;
  let redactions = 0;
  const clean = (s: string, max?: number) => {
    const r = redact(scrubContactDetails(s));
    redactions += r.redactions;
    return max ? r.text.slice(0, max) : r.text;
  };

  const maxProducts = Math.min(Math.max(Math.trunc(opts.maxProducts ?? AI_CONTEXT_MAX_PRODUCTS), 0), AI_CONTEXT_MAX_PRODUCTS);
  let productRows: { name: string; category: string | null; description: string }[] = [];
  if (opts.includeProducts !== false && maxProducts > 0) {
    productRows = await db
      .select({ name: products.name, category: categories.name, description: products.description })
      .from(products)
      .leftJoin(
        categories,
        and(eq(categories.tenantId, products.tenantId), eq(categories.storeId, products.storeId), eq(categories.id, products.categoryId)),
      )
      .where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, store.id), eq(products.status, "active")))
      .orderBy(asc(products.name), asc(products.id))
      .limit(maxProducts);
  }

  const brand: AiBrandContext["brand"] = {
    name: clean(c.brandName, LIMITS.brandName),
    description: clean(c.description),
    industry: c.industry ? clean(c.industry) : null,
    voice: c.voice,
    toneNote: clean(c.toneNote),
    targetAudience: clean(c.targetAudience),
    language: c.contentLanguage,
    marketingObjectives: clean(c.marketingObjectives),
    visualStyle: clean(c.visualStyle),
    promotionalPreferences: clean(c.promotionalPreferences),
    colours: c.brandColours,
    approvedClaims: c.approvedClaims.map((x) => clean(x)),
    prohibitedClaims: c.prohibitedClaims.map((x) => clean(x)),
    regulatedCategory: c.regulatedCategory,
  };
  const prods = productRows.map((p) => ({
    name: clean(p.name, 120),
    category: p.category ? clean(p.category, 80) : null,
    shortDescription: clean(p.description.replace(/\s+/g, " ").trim(), PRODUCT_DESC_MAX),
  }));

  const render = (list: typeof prods) => {
    const lines = [
      `Brand: ${brand.name || "(not set)"}`,
      brand.industry ? `Industry: ${brand.industry}` : "",
      brand.description ? `About: ${brand.description}` : "",
      brand.voice ? `Voice: ${brand.voice}${brand.toneNote ? ` (${brand.toneNote})` : ""}` : "",
      brand.targetAudience ? `Audience: ${brand.targetAudience}` : "",
      `Write in language code: ${brand.language}`,
      brand.marketingObjectives ? `Goals: ${brand.marketingObjectives}` : "",
      brand.visualStyle ? `Visual style: ${brand.visualStyle}` : "",
      brand.promotionalPreferences ? `Promotion preferences: ${brand.promotionalPreferences}` : "",
      brand.approvedClaims.length ? `Claims the merchant approved: ${brand.approvedClaims.join("; ")}` : "",
      brand.prohibitedClaims.length ? `Never say: ${brand.prohibitedClaims.join("; ")}` : "",
      brand.regulatedCategory ? "Regulated category: do not make health, safety or legal claims; a person reviews all text." : "",
      list.length ? `Products:\n${list.map((p) => `- ${p.name}${p.category ? ` [${p.category}]` : ""}${p.shortDescription ? `: ${p.shortDescription}` : ""}`).join("\n")}` : "",
    ];
    return lines.filter(Boolean).join("\n");
  };
  let kept = prods;
  let textOut = render(kept);
  let truncated = false;
  while (textOut.length > AI_CONTEXT_MAX_CHARS && kept.length > 0) {
    kept = kept.slice(0, -1);
    truncated = true;
    textOut = render(kept);
  }
  if (textOut.length > AI_CONTEXT_MAX_CHARS) {
    textOut = textOut.slice(0, AI_CONTEXT_MAX_CHARS);
    truncated = true;
  }
  const finalText = redact(textOut);
  return {
    profileSaved: profile.saved,
    profileVersion: profile.version,
    brand,
    products: kept,
    text: finalText.text,
    redactions: redactions + finalText.redactions,
    truncated: truncated || kept.length < prods.length,
  };
}

// Kept for callers that need a count without loading rows (used by the UI summary).
export async function countActiveProducts(db: Db, ctx: TenantContext, storeId: string): Promise<number> {
  authorize(ctx, "brand.read");
  const store = await getStore(db, ctx, storeId);
  const [r] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(products)
    .where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, store.id), eq(products.status, "active")));
  return r?.n ?? 0;
}
