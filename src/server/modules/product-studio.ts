/**
 * Guided "add product" flow (Product Studio): auto-saved drafts, product extras (confirmed attributes,
 * features, size guide) and turning a finished draft into a real product.
 *
 * Nothing is public or saved to the catalogue until the merchant presses Save on the review step.
 * `completeStudioDraft` reuses the catalogue, media and SEO services (their validation, authorization and
 * audit apply). It can be repeated safely: each step skips what a previous attempt already did.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { cut } from "@/lib/cut";
import { parseMajorToMinor } from "@/lib/money";
import type { Db } from "@/server/db/factory";
import { mediaAssets, productExtras, productStudioDrafts, products, variants, type ProductExtras, type ProductStudioDraft, type SizeGuide, type Store } from "@/server/db/schema";
import { authorize, can, type TenantContext } from "@/server/tenancy/permissions";
import { createProduct, createVariant, slugify, optionKey } from "./catalogue";
import { DomainError } from "./errors";
import { resolveIndustryAi } from "./industry-ai";
import { attachProductImages, deleteMedia, discardUnkeptCandidates, MAX_PRODUCT_IMAGES } from "./media";
import { buildSizeGuideDraft, type SizeGuideInput } from "./product-copy";
import { upsertSeoMeta } from "./seo";
import { getStore } from "./stores";
import { storeLineage } from "./studio";

export const MAX_OPEN_DRAFTS = 20;
const short = (n: number) => z.string().max(n).transform((v) => v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ""));

const variantDraft = z.object({ title: short(120), sku: short(64), options: short(200).default(""), price: short(20).default(""), stock: short(10).default("") });

/** Everything the flow remembers. Bounded; unknown keys are dropped. All text is the merchant's or an editable draft. */
export const studioDraftData = z.object({
  step: z.number().int().min(1).max(5).default(1),
  sourceAssetId: z.uuid().nullable().default(null),
  jobId: z.uuid().nullable().default(null),
  aiJobId: z.uuid().nullable().default(null),
  selected: z.array(z.uuid()).max(MAX_PRODUCT_IMAGES).default([]),
  name: short(120).default(""),
  productType: short(60).default(""),
  facts: short(1500).default(""),
  attributes: z.record(z.string().max(40), short(120)).default({}),
  title: short(120).default(""),
  description: short(5000).default(""),
  features: short(1500).default(""),
  metaTitle: short(200).default(""),
  metaDescription: short(400).default(""),
  altText: short(160).default(""),
  categoryId: z.string().max(40).default(""),
  copyLabel: short(40).default(""),
  price: short(20).default(""),
  sku: short(64).default(""),
  stock: short(10).default(""),
  variants: z.array(variantDraft).max(30).default([]),
  status: z.enum(["draft", "active"]).default("draft"),
});
export type StudioDraftData = z.output<typeof studioDraftData>;

export interface StudioDraftView {
  id: string;
  status: string;
  data: StudioDraftData;
  productId: string | null;
  updatedAt: Date;
}

const toView = (d: ProductStudioDraft): StudioDraftView => ({ id: d.id, status: d.status, data: studioDraftData.parse(d.data ?? {}), productId: d.productId, updatedAt: d.updatedAt });

async function nativeStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Products of a connected store are managed on the connected platform.");
  return store;
}

async function loadDraft(db: Db, ctx: TenantContext, storeId: string, draftId: string): Promise<ProductStudioDraft> {
  if (!z.uuid().safeParse(draftId).success) throw new DomainError("not_found", "Draft not found.");
  const [d] = await db
    .select()
    .from(productStudioDrafts)
    .where(and(eq(productStudioDrafts.tenantId, ctx.tenantId), eq(productStudioDrafts.storeId, storeId), eq(productStudioDrafts.id, draftId)))
    .limit(1);
  if (!d) throw new DomainError("not_found", "Draft not found.");
  return d;
}

const BLANK_REUSE_MS = 10 * 60 * 1000;
/** Nothing was entered yet: every value is still the default (the step may have moved). */
function isBlankDraft(data: unknown): boolean {
  const d = studioDraftData.safeParse(data);
  return d.success && JSON.stringify({ ...d.data, step: 1 }) === JSON.stringify(studioDraftData.parse({}));
}

export async function createStudioDraft(db: Db, ctx: TenantContext, storeId: string): Promise<StudioDraftView> {
  authorize(ctx, "catalogue.write");
  const store = await nativeStore(db, ctx, storeId);
  const open = await db
    .select()
    .from(productStudioDrafts)
    .where(and(eq(productStudioDrafts.tenantId, ctx.tenantId), eq(productStudioDrafts.storeId, store.id), eq(productStudioDrafts.status, "open")))
    .orderBy(productStudioDrafts.updatedAt);
  // A visit that ended before the first photo leaves a blank draft: use this person's old ones again instead of piling
  // them up. Fresh ones are left alone (another tab may be working in one) unless the limit is reached.
  const blank = open.find((d) => d.createdBy === ctx.userId && isBlankDraft(d.data) && (open.length >= MAX_OPEN_DRAFTS || Date.now() - d.updatedAt.getTime() > BLANK_REUSE_MS));
  if (blank) {
    // Taken by touching it: a second tab opening at the same moment, or right after, does not get the same draft.
    const [mine] = await db
      .update(productStudioDrafts)
      .set({ updatedAt: new Date() })
      .where(and(eq(productStudioDrafts.tenantId, ctx.tenantId), eq(productStudioDrafts.storeId, store.id), eq(productStudioDrafts.id, blank.id), eq(productStudioDrafts.status, "open"), sql`date_trunc('milliseconds', ${productStudioDrafts.updatedAt}) = ${blank.updatedAt.toISOString()}::timestamptz`))
      .returning();
    if (mine) return toView(mine);
  }
  if (open.length >= MAX_OPEN_DRAFTS) throw new DomainError("limit_reached", `You have ${MAX_OPEN_DRAFTS} unfinished product drafts. Finish or discard one first.`);
  const [row] = await db.insert(productStudioDrafts).values({ tenantId: ctx.tenantId, storeId: store.id, createdBy: ctx.userId, data: studioDraftData.parse({}) }).returning();
  return toView(row!);
}

export async function getStudioDraft(db: Db, ctx: TenantContext, storeId: string, draftId: string): Promise<StudioDraftView> {
  authorize(ctx, "catalogue.write");
  const store = await nativeStore(db, ctx, storeId);
  return toView(await loadDraft(db, ctx, store.id, draftId));
}

export async function listOpenStudioDrafts(db: Db, ctx: TenantContext, storeId: string): Promise<StudioDraftView[]> {
  authorize(ctx, "catalogue.read");
  const store = await getStore(db, ctx, storeId);
  const rows = await db
    .select()
    .from(productStudioDrafts)
    .where(and(eq(productStudioDrafts.tenantId, ctx.tenantId), eq(productStudioDrafts.storeId, store.id), eq(productStudioDrafts.status, "open")))
    .orderBy(desc(productStudioDrafts.updatedAt))
    .limit(MAX_OPEN_DRAFTS);
  return rows.map(toView);
}

/** Auto-save. Only an open draft can change. */
export async function saveStudioDraft(db: Db, ctx: TenantContext, storeId: string, draftId: string, data: unknown): Promise<StudioDraftView> {
  authorize(ctx, "catalogue.write");
  const store = await nativeStore(db, ctx, storeId);
  const draft = await loadDraft(db, ctx, store.id, draftId);
  if (draft.status !== "open") throw new DomainError("conflict", "This draft is already finished.");
  const parsed = studioDraftData.safeParse(data);
  if (!parsed.success) throw new DomainError("validation", "The draft could not be saved. Refresh and try again.");
  const sourceId = parsed.data.sourceAssetId;
  const row = await db.transaction(async (tx) => {
    if (sourceId) {
      await lockSourcePhoto(tx as unknown as Db, sourceId);
      const [photo] = await tx.select({ id: mediaAssets.id }).from(mediaAssets).where(and(eq(mediaAssets.tenantId, ctx.tenantId), eq(mediaAssets.storeId, store.id), eq(mediaAssets.id, sourceId))).limit(1);
      if (!photo) throw new DomainError("validation", "That photo is no longer available. Add the photo again.");
    }
    const [saved] = await tx
      .update(productStudioDrafts)
      .set({ data: parsed.data, updatedAt: new Date() })
      .where(and(eq(productStudioDrafts.tenantId, ctx.tenantId), eq(productStudioDrafts.storeId, store.id), eq(productStudioDrafts.id, draft.id), eq(productStudioDrafts.status, "open")))
      .returning();
    return saved;
  });
  if (!row) throw new DomainError("conflict", "This draft is already finished.");
  return toView(row);
}

/** Saving a draft and cleaning up after one take turns per photo, so a photo is never deleted while a draft picks it. */
async function lockSourcePhoto(tx: Db, sourceAssetId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`studio-photo:${sourceAssetId}`}))`);
}

/** Removes the results nobody kept and, unless a product uses it, the photo itself. Leaves both alone while an open draft works from them. */
async function cleanUpSourcePhoto(db: Db, ctx: TenantContext, storeId: string, sourceAssetId: string, keepPhoto: boolean): Promise<void> {
  if (!can(ctx.role, "media.manage")) return;
  const s = { tenantId: ctx.tenantId, storeId };
  await db.transaction(async (outer) => {
    const tx = outer as unknown as Db;
    await lockSourcePhoto(tx, sourceAssetId);
    if (await usedByOpenDraft(tx, s, sourceAssetId)) return;
    await discardUnkeptCandidates(tx, s, sourceAssetId);
    // Its own savepoint: a photo still used elsewhere is refused and stays.
    if (!keepPhoto) await tx.transaction((inner) => deleteMedia(inner as unknown as Db, ctx, storeId, sourceAssetId)).catch(() => undefined);
  });
}

/** Whether an open draft (the finished one is no longer open) works from this photo; its results must then survive. */
async function usedByOpenDraft(db: Db, s: { tenantId: string; storeId: string }, sourceAssetId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: productStudioDrafts.id })
    .from(productStudioDrafts)
    .where(and(eq(productStudioDrafts.tenantId, s.tenantId), eq(productStudioDrafts.storeId, s.storeId), eq(productStudioDrafts.status, "open"), sql`${productStudioDrafts.data}->>'sourceAssetId' = ${sourceAssetId}`))
    .limit(1);
  return !!row;
}

/** Discards a draft: studio candidates that were never kept are deleted, and so is the uploaded photo if nothing uses it. */
export async function discardStudioDraft(db: Db, ctx: TenantContext, storeId: string, draftId: string): Promise<void> {
  authorize(ctx, "catalogue.write");
  const store = await nativeStore(db, ctx, storeId);
  const draft = await loadDraft(db, ctx, store.id, draftId);
  if (draft.status !== "open") return;
  const data = studioDraftData.parse(draft.data ?? {});
  await db.update(productStudioDrafts).set({ status: "discarded", updatedAt: new Date() }).where(and(eq(productStudioDrafts.tenantId, ctx.tenantId), eq(productStudioDrafts.id, draft.id)));
  if (data.sourceAssetId) await cleanUpSourcePhoto(db, ctx, store.id, data.sourceAssetId, false);
}

/* ----------------------------------------------------------------- extras */

const extrasInput = z.object({
  attributes: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z.string().trim().max(120)).default({}),
  features: z.array(z.string().trim().min(1).max(160)).max(8).default([]),
});

export async function getProductExtras(db: Db, ctx: TenantContext, storeId: string, productId: string): Promise<ProductExtras | null> {
  authorize(ctx, "catalogue.read");
  const store = await getStore(db, ctx, storeId);
  if (!z.uuid().safeParse(productId).success) return null;
  const [row] = await db.select().from(productExtras).where(and(eq(productExtras.tenantId, ctx.tenantId), eq(productExtras.storeId, store.id), eq(productExtras.productId, productId))).limit(1);
  return row ?? null;
}

async function upsertExtras(db: Db, ctx: TenantContext, storeId: string, productId: string, set: Partial<Pick<ProductExtras, "attributes" | "features" | "sizeGuide">>): Promise<void> {
  const [p] = await db.select({ id: products.id }).from(products).where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, storeId), eq(products.id, productId))).limit(1);
  if (!p) throw new DomainError("not_found", "Product not found.");
  const now = new Date();
  await db
    .insert(productExtras)
    .values({ tenantId: ctx.tenantId, storeId, productId, ...set, updatedAt: now })
    .onConflictDoUpdate({ target: productExtras.productId, set: { ...set, updatedAt: now }, setWhere: eq(productExtras.tenantId, ctx.tenantId) });
}

/** Saves merchant-confirmed attributes and features. Only attribute keys of the store's industry are kept; empty values are dropped. */
export async function saveProductExtras(db: Db, ctx: TenantContext, storeId: string, productId: string, input: z.input<typeof extrasInput>): Promise<void> {
  authorize(ctx, "catalogue.write");
  const store = await nativeStore(db, ctx, storeId);
  if (!z.uuid().safeParse(productId).success) throw new DomainError("not_found", "Product not found.");
  const r = extrasInput.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Check the product details.");
  const allowed = new Set(resolveIndustryAi(await storeLineage(db, ctx.tenantId, store.id)).copyAttributes.map((a) => a.key));
  const attributes = Object.fromEntries(Object.entries(r.data.attributes).filter(([k, v]) => allowed.has(k) && v));
  await upsertExtras(db, ctx, store.id, productId, { attributes, features: r.data.features });
}

/** Saves (or clears, with null) the size guide built from the merchant's measurements. */
export async function saveSizeGuide(db: Db, ctx: TenantContext, storeId: string, productId: string, input: SizeGuideInput | null): Promise<{ missing: string[] }> {
  authorize(ctx, "catalogue.write");
  const store = await nativeStore(db, ctx, storeId);
  if (!z.uuid().safeParse(productId).success) throw new DomainError("not_found", "Product not found.");
  if (input === null) {
    await upsertExtras(db, ctx, store.id, productId, { sizeGuide: null });
    return { missing: [] };
  }
  const { guide, missing } = buildSizeGuideDraft(input);
  await upsertExtras(db, ctx, store.id, productId, { sizeGuide: guide });
  return { missing };
}

export interface PublicProductExtras {
  attributes: { label: string; value: string }[];
  features: string[];
  sizeGuide: SizeGuide | null;
}

/** Storefront read for one product id of a server-resolved store. */
export async function getPublicProductExtras(db: Db, store: Pick<Store, "id" | "tenantId">, productId: string): Promise<PublicProductExtras | null> {
  const [row] = await db.select().from(productExtras).where(and(eq(productExtras.tenantId, store.tenantId), eq(productExtras.storeId, store.id), eq(productExtras.productId, productId))).limit(1);
  if (!row) return null;
  const defs = resolveIndustryAi(await storeLineage(db, store.tenantId, store.id)).copyAttributes;
  const attributes = defs.filter((d) => row.attributes[d.key]).map((d) => ({ label: d.label, value: row.attributes[d.key]! }));
  if (!attributes.length && !row.features.length && !row.sizeGuide) return null;
  return { attributes, features: row.features, sizeGuide: row.sizeGuide ?? null };
}

/* --------------------------------------------------------------- complete */

const lines = (s: string, max: number) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, max);

function parseOptions(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const i = part.indexOf(":");
    if (i <= 0 || !part.slice(i + 1).trim()) throw new DomainError("validation", 'Write options as "Name: value", for example Size: M, Colour: Blue.', { variants: 'Write options as "Name: value".' });
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

const fieldError = (field: string, message: string) => new DomainError("validation", message, { [field]: message });

function stockOf(raw: string, field: string): number {
  const t = raw.trim();
  if (!t) return 0;
  if (!/^\d{1,7}$/.test(t)) throw fieldError(field, "Stock must be a whole number, 0 or more.");
  return Number(t);
}

/**
 * Creates the product from a reviewed draft: product, variants with opening stock, chosen photos with
 * descriptions, confirmed attributes/features, search title and description. Returns the product id.
 */
export async function completeStudioDraft(db: Db, ctx: TenantContext, storeId: string, draftId: string): Promise<{ productId: string }> {
  authorize(ctx, "catalogue.write");
  const store = await nativeStore(db, ctx, storeId);
  const draft = await loadDraft(db, ctx, store.id, draftId);
  if (draft.status === "completed" && draft.productId) return { productId: draft.productId };
  if (draft.status !== "open") throw new DomainError("conflict", "This draft was discarded.");
  const d = studioDraftData.parse(draft.data ?? {});
  const currency = store.currency ?? "";
  const s = { tenantId: ctx.tenantId, storeId: store.id };

  // Validate everything that can be validated BEFORE the first write.
  const title = d.title.trim() || d.name.trim();
  if (title.length < 2) throw fieldError("title", "Enter a product title.");
  const priceMinor = parseMajorToMinor(d.price, currency);
  if (priceMinor === null) throw fieldError("price", `Enter a price in ${currency}, like 499.00 (no symbols).`);
  const wanted = d.variants.length
    ? d.variants.map((v, i) => {
        const p = v.price.trim() ? parseMajorToMinor(v.price, currency) : null;
        if (v.price.trim() && p === null) throw fieldError("variants", `Option ${i + 1}: enter a price like 499.00 or leave it empty.`);
        if (p === 0) throw fieldError("variants", `Option ${i + 1}: enter a price above 0, or leave it empty to use the product price.`);
        if (!v.sku.trim()) throw fieldError("variants", `Option ${i + 1}: enter a SKU.`);
        return { title: v.title.trim() || `Option ${i + 1}`, sku: v.sku.trim(), optionValues: parseOptions(v.options), priceOverrideMinor: p, initialStock: stockOf(v.stock, "variants") };
      })
    : [{ title: "Default", sku: d.sku.trim() || `${(slugify(title) || "item").slice(0, 40)}-${draft.id.slice(0, 6)}`.toUpperCase(), optionValues: {}, priceOverrideMinor: null, initialStock: stockOf(d.stock, "stock") }];
  const skus = wanted.map((v) => v.sku.toUpperCase());
  if (new Set(skus).size !== skus.length) throw fieldError("variants", "Each option needs its own SKU.");
  const choices = wanted.filter((v) => Object.keys(v.optionValues).length > 0).map((v) => optionKey(v.optionValues));
  if (new Set(choices).size !== choices.length) throw fieldError("variants", "Two options are the same. Change or remove one of them.");
  if (d.status === "active" && priceMinor === 0 && wanted.every((v) => !v.priceOverrideMinor)) throw fieldError("price", "Set a price above zero to make the product active.");
  if (d.selected.length && !can(ctx.role, "media.manage")) throw new DomainError("forbidden", "Your role cannot add photos to products.");
  if (d.selected.length) {
    const rows = await db
      .select({ id: mediaAssets.id, source: mediaAssets.sourceAssetId })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId), inArray(mediaAssets.id, d.selected)));
    const ok = rows.filter((r) => r.id === d.sourceAssetId || (r.source !== null && r.source === d.sourceAssetId));
    if (ok.length !== new Set(d.selected).size) throw fieldError("selected", "One of the chosen photos is no longer available. Go back and choose again.");
  }

  let productId = draft.productId;
  if (!productId) {
    const p = await createProduct(db, ctx, store.id, {
      name: title,
      description: d.description.trim(),
      // Created as a draft and switched on last, so a half-finished product is never public.
      status: "draft",
      basePriceMinor: priceMinor,
      categoryId: z.uuid().safeParse(d.categoryId).success ? d.categoryId : null,
    });
    productId = p.id;
    await db.update(productStudioDrafts).set({ productId, updatedAt: new Date() }).where(and(eq(productStudioDrafts.tenantId, s.tenantId), eq(productStudioDrafts.id, draft.id)));
  }

  const have = await db.select({ sku: variants.sku }).from(variants).where(and(eq(variants.tenantId, s.tenantId), eq(variants.storeId, s.storeId), eq(variants.productId, productId)));
  const haveSkus = new Set(have.map((v) => v.sku));
  for (const v of wanted) if (!haveSkus.has(v.sku.toUpperCase())) await createVariant(db, ctx, store.id, productId, v);

  if (d.selected.length) {
    const alt = d.altText.trim();
    await attachProductImages(db, ctx, store.id, productId, d.selected.map((assetId) => ({ assetId, altText: alt })));
  }
  const features = lines(d.features, 8).map((f) => cut(f, 160));
  if (features.length || Object.values(d.attributes).some((v) => v.trim())) await saveProductExtras(db, ctx, store.id, productId, { attributes: d.attributes, features });
  if ((d.metaTitle.trim() || d.metaDescription.trim()) && can(ctx.role, "seo.manage")) {
    await upsertSeoMeta(db, ctx, store.id, { entityType: "product", entityId: productId, metaTitle: cut(d.metaTitle.trim(), 70), metaDescription: cut(d.metaDescription.trim(), 170), robots: "index", ogTitle: "", ogDescription: "" });
  }
  if (d.status === "active") {
    const { updateProduct } = await import("./catalogue");
    await updateProduct(db, ctx, store.id, productId, { status: "active" });
  }
  await db.update(productStudioDrafts).set({ status: "completed", updatedAt: new Date() }).where(and(eq(productStudioDrafts.tenantId, s.tenantId), eq(productStudioDrafts.id, draft.id)));
  // The original photo stays as the protected reference when an image made from it is used; otherwise it is removed if unused.
  if (d.sourceAssetId) await cleanUpSourcePhoto(db, ctx, store.id, d.sourceAssetId, d.selected.includes(d.sourceAssetId));
  return { productId };
}
