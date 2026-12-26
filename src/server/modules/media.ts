/**
 * Media library and product images (native stores).
 *
 * Rules: every function takes a server-resolved TenantContext (or, for public reads, a store resolved on
 * the server from its slug/host), authorizes first and scopes every query by tenant AND store. Another
 * tenant's id behaves exactly like a missing one. Image bytes and file names are never logged or audited.
 *
 * Alt text rule: alt text is optional. An image without it is described by the product name on the
 * storefront; the merchant screen points out images that still need a description. It never blocks publishing.
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import {
  blogPosts,
  mediaAssets,
  mediaRenditions,
  productMedia,
  products,
  stores,
  tenants,
  usageCounters,
  variants,
  type MediaAsset,
  type MediaKind,
  type MediaProvenance,
  type MediaRendition,
  type Store,
} from "@/server/db/schema";
import { MEDIA_KIND_LABEL as MEDIA_LABELS } from "@/lib/media-labels";
import { normaliseImage, pickRendition, type NormalisedImage } from "@/server/media/image";
import { activeStorage, storageFor, storageKey } from "@/server/media/storage";
import { authorize, can, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { getStore } from "./stores";
import { zodFieldErrors } from "./validation";

export const MAX_PRODUCT_IMAGES = 12;
export const MAX_STORE_ASSETS = 5000;
export const ALT_TEXT_MAX = 160;
/** Technical safety ceiling per organization for the interim database storage. NOT a commercial allowance. */
export const DEFAULT_TENANT_MEDIA_BYTES = 250 * 1024 * 1024;
export const STORAGE_METRIC = "media_storage_bytes";

export function tenantMediaByteCap(): number {
  const raw = Number(process.env.MEDIA_TENANT_MAX_BYTES);
  return Number.isSafeInteger(raw) && raw > 0 ? raw : DEFAULT_TENANT_MEDIA_BYTES;
}

type Scoped = { tenantId: string; storeId: string };
const uuid = z.uuid();
function assertUuid(id: string, what: string): void {
  if (!uuid.safeParse(id).success) throw new DomainError("not_found", `${what} not found.`);
}

async function nativeStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Photos are managed on the connected platform for a connected store.");
  return store;
}

const altSchema = z
  .string()
  .trim()
  .max(ALT_TEXT_MAX, `Keep the description under ${ALT_TEXT_MAX} characters.`)
  .refine((v) => !/[\u0000-\u001f\u007f<>]/.test(v), "Remove line breaks and angle brackets.");

/* ----------------------------------------------------------------- views */

export interface ImageSource {
  url: string;
  width: number;
  height: number;
}

export interface MediaView {
  id: string;
  kind: MediaKind;
  /** Honest label for the merchant: Original photo / Enhanced / AI generated. */
  label: string;
  width: number;
  height: number;
  bytes: number;
  sourceAssetId: string | null;
  provenance: MediaProvenance;
  kept: boolean;
  createdAt: Date;
  /** Smallest first. */
  sources: ImageSource[];
  thumbUrl: string;
  previewUrl: string;
}

export const MEDIA_KIND_LABEL: Record<MediaKind, string> = MEDIA_LABELS;

export const mediaUrl = (assetId: string, label: number) => `/api/media/${assetId}/${label}`;

function toSources(assetId: string, rs: Pick<MediaRendition, "label" | "width" | "height">[]): ImageSource[] {
  return [...rs].sort((a, b) => a.width - b.width).map((r) => ({ url: mediaUrl(assetId, r.label), width: r.width, height: r.height }));
}

function toView(a: MediaAsset, rs: Pick<MediaRendition, "label" | "width" | "height">[]): MediaView {
  const sources = toSources(a.id, rs);
  return {
    id: a.id,
    kind: a.kind,
    label: MEDIA_KIND_LABEL[a.kind],
    width: a.width,
    height: a.height,
    bytes: a.bytes,
    sourceAssetId: a.sourceAssetId,
    provenance: a.provenance,
    kept: a.keptAt !== null,
    createdAt: a.createdAt,
    sources,
    thumbUrl: sources[0]?.url ?? "",
    previewUrl: (pickRendition(sources, 800) ?? sources[0])?.url ?? "",
  };
}

async function renditionsFor(db: Db, s: Scoped, assetIds: string[]) {
  if (assetIds.length === 0) return new Map<string, Pick<MediaRendition, "label" | "width" | "height">[]>();
  const rows = await db
    .select({ assetId: mediaRenditions.assetId, label: mediaRenditions.label, width: mediaRenditions.width, height: mediaRenditions.height })
    .from(mediaRenditions)
    .where(and(eq(mediaRenditions.tenantId, s.tenantId), eq(mediaRenditions.storeId, s.storeId), inArray(mediaRenditions.assetId, assetIds)));
  const map = new Map<string, Pick<MediaRendition, "label" | "width" | "height">[]>();
  for (const r of rows) map.set(r.assetId, [...(map.get(r.assetId) ?? []), r]);
  return map;
}

async function loadAsset(db: Db, s: Scoped, assetId: string): Promise<MediaAsset> {
  assertUuid(assetId, "Photo");
  const [a] = await db
    .select()
    .from(mediaAssets)
    .where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId), eq(mediaAssets.id, assetId)))
    .limit(1);
  if (!a) throw new DomainError("not_found", "Photo not found.");
  return a;
}

export async function getMedia(db: Db, ctx: TenantContext, storeId: string, assetId: string): Promise<MediaView> {
  authorize(ctx, "catalogue.read");
  const store = await getStore(db, ctx, storeId);
  const s = { tenantId: ctx.tenantId, storeId: store.id };
  const a = await loadAsset(db, s, assetId);
  return toView(a, (await renditionsFor(db, s, [a.id])).get(a.id) ?? []);
}

export async function getMediaMany(db: Db, ctx: TenantContext, storeId: string, assetIds: string[]): Promise<MediaView[]> {
  authorize(ctx, "catalogue.read");
  const store = await getStore(db, ctx, storeId);
  const ids = [...new Set(assetIds)].filter((x) => uuid.safeParse(x).success).slice(0, 50);
  if (ids.length === 0) return [];
  const s = { tenantId: ctx.tenantId, storeId: store.id };
  const rows = await db.select().from(mediaAssets).where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId), inArray(mediaAssets.id, ids)));
  const rs = await renditionsFor(db, s, rows.map((r) => r.id));
  const byId = new Map(rows.map((r) => [r.id, toView(r, rs.get(r.id) ?? [])]));
  return ids.map((x) => byId.get(x)).filter((x): x is MediaView => !!x);
}

/* ------------------------------------------------------------ usage / caps */

export async function tenantStorageBytes(db: Pick<Db, "select">, tenantId: string): Promise<number> {
  const [row] = await db.select({ n: sql<string>`coalesce(sum(${mediaAssets.bytes}), 0)` }).from(mediaAssets).where(eq(mediaAssets.tenantId, tenantId));
  return Number(row?.n ?? 0);
}

/** Sets the per-store storage gauge from the source rows (exact). Call inside the write transaction. */
async function refreshStorageGauge(tx: Pick<Db, "select" | "insert">, s: Scoped): Promise<void> {
  const [row] = await tx
    .select({ n: sql<string>`coalesce(sum(${mediaAssets.bytes}), 0)` })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId)));
  const quantity = Number(row?.n ?? 0);
  const now = new Date();
  await tx
    .insert(usageCounters)
    .values({ tenantId: s.tenantId, storeId: s.storeId, metric: STORAGE_METRIC, period: "current", quantity, accuracy: "exact", source: "media library", updatedAt: now })
    .onConflictDoUpdate({
      target: [usageCounters.tenantId, usageCounters.storeId, usageCounters.metric, usageCounters.period],
      set: { quantity, accuracy: "exact", source: "media library", updatedAt: now },
    });
}

/* ---------------------------------------------------------------- writes */

export interface StoreAssetInput extends Scoped {
  kind: MediaKind;
  image: NormalisedImage;
  sourceAssetId: string | null;
  provenance: MediaProvenance;
  kept: boolean;
  createdBy: string | null;
}

/** Room one finished picture (all sizes) may need. */
const ASSET_ROOM_BYTES = 2 * 1024 * 1024;

/** Throws `limit_reached` when another picture might not fit any more (checked before paid work). */
export async function assertStorageRoom(db: Db, s: Scoped): Promise<void> {
  if ((await tenantStorageBytes(db, s.tenantId)) + ASSET_ROOM_BYTES > tenantMediaByteCap()) throw new DomainError("limit_reached", "Your photo storage is full. Remove photos you no longer use, then try again. Nothing was made or charged.");
  const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(mediaAssets).where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId)));
  if ((count?.n ?? 0) >= MAX_STORE_ASSETS) throw new DomainError("limit_reached", `This store already has ${MAX_STORE_ASSETS} photos. Remove some, then try again. Nothing was made or charged.`);
}

/**
 * Internal: persists a normalised image (rows + bytes) and updates the storage gauge. Enforces the
 * per-tenant byte cap and per-store count cap. Callers must have authorized and resolved the store.
 */
export async function storeAsset(db: Db, input: StoreAssetInput): Promise<MediaAsset> {
  const total = input.image.renditions.reduce((n, r) => n + r.bytes.length, 0);
  const storage = activeStorage();
  const written: string[] = [];
  try {
    return await db.transaction(async (tx) => {
      // Serialise per tenant so concurrent uploads cannot jointly pass the cap.
      await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, input.tenantId)).for("update");
      const used = await tenantStorageBytes(tx, input.tenantId);
      if (used + total > tenantMediaByteCap()) {
        throw new DomainError("limit_reached", "Your photo storage is full. Remove photos you no longer use, then try again. Nothing was uploaded.");
      }
      const [count] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(mediaAssets)
        .where(and(eq(mediaAssets.tenantId, input.tenantId), eq(mediaAssets.storeId, input.storeId)));
      if ((count?.n ?? 0) >= MAX_STORE_ASSETS) throw new DomainError("limit_reached", `This store already has ${MAX_STORE_ASSETS} photos. Remove some before adding more.`);

      const [asset] = await tx
        .insert(mediaAssets)
        .values({
          tenantId: input.tenantId,
          storeId: input.storeId,
          kind: input.kind,
          isProtected: input.kind === "original",
          sourceAssetId: input.sourceAssetId,
          width: input.image.width,
          height: input.image.height,
          bytes: total,
          contentHash: input.image.contentHash,
          provenance: input.provenance,
          keptAt: input.kept ? new Date() : null,
          createdBy: input.createdBy,
        })
        .returning();
      for (const r of input.image.renditions) {
        const key = storageKey(input.tenantId, input.storeId, asset!.id, r.label);
        await storage.put(tx, { tenantId: input.tenantId, key, bytes: r.bytes });
        written.push(key);
        await tx.insert(mediaRenditions).values({
          tenantId: input.tenantId,
          storeId: input.storeId,
          assetId: asset!.id,
          label: r.label,
          width: r.width,
          height: r.height,
          bytes: r.bytes.length,
          storage: storage.id,
          storageKey: key,
          etag: `"${input.image.contentHash.slice(0, 20)}-${r.label}"`,
        });
      }
      await refreshStorageGauge(tx, input);
      return asset!;
    });
  } catch (e) {
    // The database adapter rolled back with the transaction; other adapters need their files removed.
    if (storage.id !== "database" && written.length) await storage.remove(db, written).catch(() => undefined);
    throw e;
  }
}

/** Merchant upload: validates and normalises the bytes, keeps the result as a protected original. */
export async function uploadMedia(db: Db, ctx: TenantContext, storeId: string, bytes: Uint8Array): Promise<MediaView> {
  authorize(ctx, "media.manage");
  const store = await nativeStore(db, ctx, storeId);
  const image = await normaliseImage(bytes);
  const asset = await storeAsset(db, {
    tenantId: ctx.tenantId,
    storeId: store.id,
    kind: "original",
    image,
    sourceAssetId: null,
    provenance: { provider: "upload", model: null, direction: null, directionLabel: null, jobId: null, producedAt: new Date().toISOString() },
    kept: true,
    createdBy: ctx.userId,
  });
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: store.id,
    actorType: "user",
    actorId: ctx.userId,
    action: "media.uploaded",
    targetType: "media_asset",
    targetId: asset.id,
    summary: { width: asset.width, height: asset.height, bytes: asset.bytes, sourceFormat: image.sourceFormat },
  });
  return getMedia(db, ctx, store.id, asset.id);
}

/** Internal: largest stored bytes of an asset (for the studio and try-on). Tenant + store scoped. */
export async function readAssetBytes(db: Db, s: Scoped, assetId: string, wantedWidth = 1600): Promise<{ asset: MediaAsset; bytes: Buffer; width: number; height: number }> {
  const asset = await loadAsset(db, s, assetId);
  const rs = await db
    .select()
    .from(mediaRenditions)
    .where(and(eq(mediaRenditions.tenantId, s.tenantId), eq(mediaRenditions.storeId, s.storeId), eq(mediaRenditions.assetId, asset.id)));
  const r = pickRendition(rs, wantedWidth);
  const bytes = r ? await storageFor(r.storage)?.get(db, r.storageKey) : null;
  if (!r || !bytes) throw new DomainError("unavailable", "That photo's file is missing from storage. Upload it again.");
  return { asset, bytes, width: r.width, height: r.height };
}

async function removeAssets(db: Db, s: Scoped, assetIds: string[]): Promise<number> {
  if (assetIds.length === 0) return 0;
  const rs = await db
    .select({ storage: mediaRenditions.storage, key: mediaRenditions.storageKey })
    .from(mediaRenditions)
    .where(and(eq(mediaRenditions.tenantId, s.tenantId), eq(mediaRenditions.storeId, s.storeId), inArray(mediaRenditions.assetId, assetIds)));
  await db.transaction(async (tx) => {
    for (const id of ["database"]) await storageFor(id)!.remove(tx, rs.filter((r) => r.storage === id).map((r) => r.key));
    await tx.delete(mediaAssets).where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId), inArray(mediaAssets.id, assetIds)));
    await refreshStorageGauge(tx, s);
  });
  const other = rs.filter((r) => r.storage !== "database");
  for (const id of new Set(other.map((r) => r.storage))) await storageFor(id)?.remove(db, other.filter((r) => r.storage === id).map((r) => r.key)).catch(() => undefined);
  return assetIds.length;
}

/**
 * Deletes a photo that no product uses. A protected original cannot be deleted while an image made
 * from it is still kept (the original is the reference the merchant compares against).
 */
export async function deleteMedia(db: Db, ctx: TenantContext, storeId: string, assetId: string): Promise<void> {
  authorize(ctx, "media.manage");
  const store = await nativeStore(db, ctx, storeId);
  const s = { tenantId: ctx.tenantId, storeId: store.id };
  const asset = await loadAsset(db, s, assetId);
  const [used] = await db.select({ id: productMedia.id }).from(productMedia).where(and(eq(productMedia.tenantId, s.tenantId), eq(productMedia.storeId, s.storeId), eq(productMedia.assetId, asset.id))).limit(1);
  if (used) throw new DomainError("conflict", "This photo is used by a product. Remove it from the product first.");
  const [cover] = await db.select({ id: blogPosts.id }).from(blogPosts).where(and(eq(blogPosts.tenantId, s.tenantId), eq(blogPosts.storeId, s.storeId), eq(blogPosts.coverMediaId, asset.id))).limit(1);
  if (cover) throw new DomainError("conflict", "This photo is the cover of a blog post. Choose another cover for that post first.");
  const derived = await db
    .select({ id: mediaAssets.id, keptAt: mediaAssets.keptAt })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId), eq(mediaAssets.sourceAssetId, asset.id)));
  if (derived.some((d) => d.keptAt !== null)) throw new DomainError("conflict", "This is the original of images you kept. Remove those images first.");
  // Unchosen studio candidates go with their original. Studio job rows that point at them are removed by the caller's cleanup.
  await db.transaction(async (tx) => {
    const ids = [asset.id, ...derived.map((d) => d.id)];
    await tx.execute(sql`delete from studio_jobs where tenant_id = ${s.tenantId} and store_id = ${s.storeId} and source_asset_id = ${asset.id}`);
    await tx.execute(sql`update studio_job_items set result_asset_id = null where tenant_id = ${s.tenantId} and store_id = ${s.storeId} and result_asset_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  });
  await removeAssets(db, s, [...derived.map((d) => d.id), asset.id]);
  await recordAudit(db, { tenantId: ctx.tenantId, storeId: store.id, actorType: "user", actorId: ctx.userId, action: "media.deleted", targetType: "media_asset", targetId: asset.id });
}

/** Internal: removes studio candidates of a source photo that the merchant did not keep. */
export async function discardUnkeptCandidates(db: Db, s: Scoped, sourceAssetId: string): Promise<number> {
  const rows = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId), eq(mediaAssets.sourceAssetId, sourceAssetId), isNull(mediaAssets.keptAt)));
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return 0;
  await db.execute(sql`update studio_job_items set result_asset_id = null where tenant_id = ${s.tenantId} and store_id = ${s.storeId} and result_asset_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  return removeAssets(db, s, ids);
}

/* --------------------------------------------------------- product images */

export interface ProductImageView {
  id: string;
  assetId: string;
  variantId: string | null;
  position: number;
  isPrimary: boolean;
  altText: string;
  media: MediaView;
}

async function loadProductId(db: Db, s: Scoped, productId: string): Promise<string> {
  assertUuid(productId, "Product");
  const [p] = await db.select({ id: products.id }).from(products).where(and(eq(products.tenantId, s.tenantId), eq(products.storeId, s.storeId), eq(products.id, productId))).limit(1);
  if (!p) throw new DomainError("not_found", "Product not found.");
  return p.id;
}

export async function listProductImages(db: Db, ctx: TenantContext, storeId: string, productId: string): Promise<ProductImageView[]> {
  authorize(ctx, "catalogue.read");
  const store = await getStore(db, ctx, storeId);
  const s = { tenantId: ctx.tenantId, storeId: store.id };
  await loadProductId(db, s, productId);
  const rows = await db
    .select({ pm: productMedia, asset: mediaAssets })
    .from(productMedia)
    .innerJoin(mediaAssets, and(eq(mediaAssets.tenantId, productMedia.tenantId), eq(mediaAssets.storeId, productMedia.storeId), eq(mediaAssets.id, productMedia.assetId)))
    .where(and(eq(productMedia.tenantId, s.tenantId), eq(productMedia.storeId, s.storeId), eq(productMedia.productId, productId)))
    .orderBy(asc(productMedia.position), asc(productMedia.createdAt));
  const rs = await renditionsFor(db, s, rows.map((r) => r.asset.id));
  return rows.map(({ pm, asset }) => ({
    id: pm.id,
    assetId: pm.assetId,
    variantId: pm.variantId,
    position: pm.position,
    isPrimary: pm.isPrimary,
    altText: pm.altText,
    media: toView(asset, rs.get(asset.id) ?? []),
  }));
}

function parseAlt(raw: unknown): string {
  const r = altSchema.safeParse(raw ?? "");
  if (!r.success) throw new DomainError("validation", "Check the image description.", { altText: zodFieldErrors(r.error).altText ?? r.error.issues[0]?.message ?? "Invalid description." });
  return r.data;
}

async function assertVariant(db: Pick<Db, "select">, s: Scoped, productId: string, variantId: string): Promise<void> {
  assertUuid(variantId, "Variant");
  const [v] = await db
    .select({ id: variants.id })
    .from(variants)
    .where(and(eq(variants.tenantId, s.tenantId), eq(variants.storeId, s.storeId), eq(variants.productId, productId), eq(variants.id, variantId)))
    .limit(1);
  if (!v) throw new DomainError("validation", "Choose a variant of this product.", { variantId: "Choose a variant of this product." });
}

/** Attaches photos to a product, in the order given. The first image of a product becomes the main image. */
export async function attachProductImages(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  productId: string,
  items: { assetId: string; altText?: string; variantId?: string | null }[],
): Promise<void> {
  authorize(ctx, "media.manage");
  const store = await nativeStore(db, ctx, storeId);
  const s = { tenantId: ctx.tenantId, storeId: store.id };
  await loadProductId(db, s, productId);
  if (items.length === 0) return;
  if (items.length > MAX_PRODUCT_IMAGES) throw new DomainError("validation", `A product can have at most ${MAX_PRODUCT_IMAGES} photos.`);
  const cleaned: { assetId: string; altText: string; variantId: string | null }[] = [];
  for (const it of items) {
    const asset = await loadAsset(db, s, it.assetId);
    if (it.variantId) await assertVariant(db, s, productId, it.variantId);
    cleaned.push({ assetId: asset.id, altText: parseAlt(it.altText), variantId: it.variantId ?? null });
  }
  await db.transaction(async (tx) => {
    // Lock the product row so two attaches cannot both become "first".
    await tx.select({ id: products.id }).from(products).where(and(eq(products.tenantId, s.tenantId), eq(products.storeId, s.storeId), eq(products.id, productId))).for("update");
    const existing = await tx
      .select({ assetId: productMedia.assetId, position: productMedia.position, isPrimary: productMedia.isPrimary })
      .from(productMedia)
      .where(and(eq(productMedia.tenantId, s.tenantId), eq(productMedia.storeId, s.storeId), eq(productMedia.productId, productId)));
    const have = new Set(existing.map((e) => e.assetId));
    const fresh = cleaned.filter((c, i) => !have.has(c.assetId) && cleaned.findIndex((x) => x.assetId === c.assetId) === i);
    if (existing.length + fresh.length > MAX_PRODUCT_IMAGES) throw new DomainError("validation", `A product can have at most ${MAX_PRODUCT_IMAGES} photos.`);
    let position = existing.reduce((m, e) => Math.max(m, e.position), -1) + 1;
    let needPrimary = !existing.some((e) => e.isPrimary);
    for (const c of fresh) {
      await tx.insert(productMedia).values({ ...s, productId, assetId: c.assetId, variantId: c.variantId, altText: c.altText, position: position++, isPrimary: needPrimary });
      needPrimary = false;
    }
    if (fresh.length) {
      // Choosing an image is what "keeps" a studio candidate.
      await tx
        .update(mediaAssets)
        .set({ keptAt: new Date() })
        .where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId), inArray(mediaAssets.id, fresh.map((f) => f.assetId)), isNull(mediaAssets.keptAt)));
      await recordAudit(tx as unknown as Db, { tenantId: s.tenantId, storeId: s.storeId, actorType: "user", actorId: ctx.userId, action: "product.images_attached", targetType: "product", targetId: productId, summary: { count: fresh.length } });
    }
  });
}

async function loadProductImage(db: Pick<Db, "select">, s: Scoped, productId: string, imageId: string) {
  assertUuid(imageId, "Photo");
  const [row] = await db
    .select()
    .from(productMedia)
    .where(and(eq(productMedia.tenantId, s.tenantId), eq(productMedia.storeId, s.storeId), eq(productMedia.productId, productId), eq(productMedia.id, imageId)))
    .limit(1);
  if (!row) throw new DomainError("not_found", "Photo not found.");
  return row;
}

export type ProductImageChange =
  | { op: "alt"; altText: string }
  | { op: "variant"; variantId: string | null }
  | { op: "primary" }
  | { op: "move"; direction: "up" | "down" }
  | { op: "remove" };

/** One change to one product image. Positions stay dense (0..n-1) and exactly one image is the main one. */
export async function changeProductImage(db: Db, ctx: TenantContext, storeId: string, productId: string, imageId: string, change: ProductImageChange): Promise<void> {
  authorize(ctx, "media.manage");
  const store = await nativeStore(db, ctx, storeId);
  const s = { tenantId: ctx.tenantId, storeId: store.id };
  await loadProductId(db, s, productId);
  const scope = and(eq(productMedia.tenantId, s.tenantId), eq(productMedia.storeId, s.storeId), eq(productMedia.productId, productId));
  // The change type comes from the browser: an unknown operation must never fall through to "remove".
  if (!["alt", "variant", "primary", "move", "remove"].includes((change as { op?: string }).op ?? "")) throw new DomainError("validation", "That change is not supported.");
  if (change.op === "alt") {
    const row = await loadProductImage(db, s, productId, imageId);
    await db.update(productMedia).set({ altText: parseAlt(change.altText) }).where(and(scope, eq(productMedia.id, row.id)));
    return;
  }
  if (change.op === "variant") {
    const row = await loadProductImage(db, s, productId, imageId);
    if (change.variantId) await assertVariant(db, s, productId, change.variantId);
    await db.update(productMedia).set({ variantId: change.variantId || null }).where(and(scope, eq(productMedia.id, row.id)));
    return;
  }
  await db.transaction(async (tx) => {
    await tx.select({ id: products.id }).from(products).where(and(eq(products.tenantId, s.tenantId), eq(products.storeId, s.storeId), eq(products.id, productId))).for("update");
    const row = await loadProductImage(tx, s, productId, imageId);
    const all = await tx.select().from(productMedia).where(scope).orderBy(asc(productMedia.position), asc(productMedia.createdAt));
    let order = all.map((x) => x.id);
    let primary = all.find((x) => x.isPrimary)?.id ?? order[0]!;
    if (change.op === "primary") {
      primary = row.id;
      order = [row.id, ...order.filter((x) => x !== row.id)];
    } else if (change.op === "move") {
      const i = order.indexOf(row.id);
      const j = change.direction === "up" ? i - 1 : i + 1;
      if (j >= 0 && j < order.length) [order[i], order[j]] = [order[j]!, order[i]!];
    } else {
      order = order.filter((x) => x !== row.id);
      await tx.delete(productMedia).where(and(scope, eq(productMedia.id, row.id)));
      if (primary === row.id) primary = order[0] ?? "";
    }
    await tx.update(productMedia).set({ isPrimary: false }).where(and(scope, eq(productMedia.isPrimary, true)));
    for (const [i, id] of order.entries()) await tx.update(productMedia).set({ position: i, isPrimary: id === primary }).where(and(scope, eq(productMedia.id, id)));
    if (change.op === "remove") {
      await recordAudit(tx as unknown as Db, { tenantId: s.tenantId, storeId: s.storeId, actorType: "user", actorId: ctx.userId, action: "product.image_removed", targetType: "product", targetId: productId });
    }
  });
}

/* --------------------------------------------------------------- serving */

export interface ServedRendition {
  bytes: Buffer | null;
  etag: string;
  /** Public = attached to an active product of an open store; safe to cache for everyone. */
  isPublic: boolean;
  contentType: "image/webp";
}

/**
 * Resolves one rendition for the media route. Public when the asset is attached to an ACTIVE product of an
 * ACTIVE native store of an active organization; otherwise only a signed-in member of the owning organization
 * may read it (drafts, studio candidates). Anything else is null: the route answers 404 either way.
 * Pass `ifNoneMatch` to skip loading the bytes when the browser already has them.
 */
export async function resolveRendition(db: Db, assetId: string, label: number, viewer: TenantContext | null, ifNoneMatch?: string | null): Promise<ServedRendition | null> {
  if (!uuid.safeParse(assetId).success || ![1600, 800, 320].includes(label)) return null;
  const [r] = await db
    .select({ tenantId: mediaRenditions.tenantId, storeId: mediaRenditions.storeId, storage: mediaRenditions.storage, key: mediaRenditions.storageKey, etag: mediaRenditions.etag })
    .from(mediaRenditions)
    .where(and(eq(mediaRenditions.assetId, assetId), eq(mediaRenditions.label, label)))
    .limit(1);
  if (!r) return null;
  const [pub] = await db
    .select({ id: productMedia.id })
    .from(productMedia)
    .innerJoin(products, and(eq(products.tenantId, productMedia.tenantId), eq(products.storeId, productMedia.storeId), eq(products.id, productMedia.productId)))
    .innerJoin(stores, and(eq(stores.tenantId, productMedia.tenantId), eq(stores.id, productMedia.storeId)))
    .innerJoin(tenants, eq(tenants.id, stores.tenantId))
    .where(
      and(
        eq(productMedia.tenantId, r.tenantId),
        eq(productMedia.storeId, r.storeId),
        eq(productMedia.assetId, assetId),
        eq(products.status, "active"),
        eq(stores.status, "active"),
        eq(stores.mode, "native"),
        eq(tenants.status, "active"),
      ),
    )
    .limit(1);
  let isPublic = Boolean(pub);
  if (!isPublic) {
    // A cover photo of a PUBLISHED blog post of an open store is public too (same store/tenant checks as above).
    const [cover] = await db
      .select({ id: blogPosts.id })
      .from(blogPosts)
      .innerJoin(stores, and(eq(stores.tenantId, blogPosts.tenantId), eq(stores.id, blogPosts.storeId)))
      .innerJoin(tenants, eq(tenants.id, stores.tenantId))
      .where(
        and(
          eq(blogPosts.tenantId, r.tenantId),
          eq(blogPosts.storeId, r.storeId),
          eq(blogPosts.coverMediaId, assetId),
          eq(blogPosts.status, "published"),
          eq(stores.status, "active"),
          eq(stores.mode, "native"),
          eq(tenants.status, "active"),
        ),
      )
      .limit(1);
    isPublic = Boolean(cover);
  }
  if (!isPublic && !(viewer && viewer.tenantId === r.tenantId && can(viewer.role, "catalogue.read"))) return null;
  if (ifNoneMatch && ifNoneMatch === r.etag) return { bytes: null, etag: r.etag, isPublic, contentType: "image/webp" };
  const bytes = await storageFor(r.storage)?.get(db, r.key);
  if (!bytes) return null;
  return { bytes, etag: r.etag, isPublic, contentType: "image/webp" };
}

/* ------------------------------------------------------- public storefront */

export interface PublicImage {
  alt: string;
  width: number;
  height: number;
  src: string;
  srcSet: string;
  variantId: string | null;
  kind: MediaKind;
}

type PublicStoreRef = Pick<Store, "id" | "tenantId">;

/** Images of the given products, main image first. Bounded: at most 48 products x 12 images. */
export async function publicImagesByProduct(db: Db, store: PublicStoreRef, productIds: string[], opts: { primaryOnly?: boolean } = {}): Promise<Map<string, PublicImage[]>> {
  const out = new Map<string, PublicImage[]>();
  const ids = [...new Set(productIds)].slice(0, 48);
  if (ids.length === 0) return out;
  const rows = await db
    .select({
      productId: productMedia.productId,
      productName: products.name,
      assetId: productMedia.assetId,
      variantId: productMedia.variantId,
      altText: productMedia.altText,
      kind: mediaAssets.kind,
    })
    .from(productMedia)
    .innerJoin(products, and(eq(products.tenantId, productMedia.tenantId), eq(products.storeId, productMedia.storeId), eq(products.id, productMedia.productId)))
    .innerJoin(mediaAssets, and(eq(mediaAssets.tenantId, productMedia.tenantId), eq(mediaAssets.storeId, productMedia.storeId), eq(mediaAssets.id, productMedia.assetId)))
    .where(
      and(
        eq(productMedia.tenantId, store.tenantId),
        eq(productMedia.storeId, store.id),
        inArray(productMedia.productId, ids),
        isNotNull(mediaAssets.keptAt),
        opts.primaryOnly ? eq(productMedia.isPrimary, true) : undefined,
      ),
    )
    .orderBy(desc(productMedia.isPrimary), asc(productMedia.position), asc(productMedia.createdAt))
    .limit(48 * MAX_PRODUCT_IMAGES);
  const rs = await renditionsFor(db, { tenantId: store.tenantId, storeId: store.id }, rows.map((r) => r.assetId));
  for (const r of rows) {
    const sources = toSources(r.assetId, rs.get(r.assetId) ?? []);
    const main = pickRendition(sources, 800);
    if (!main) continue;
    const img: PublicImage = {
      alt: r.altText || r.productName,
      width: main.width,
      height: main.height,
      src: main.url,
      srcSet: sources.map((x) => `${x.url} ${x.width}w`).join(", "),
      variantId: r.variantId,
      kind: r.kind,
    };
    out.set(r.productId, [...(out.get(r.productId) ?? []), img]);
  }
  return out;
}

/** Cart thumbnails: main image per variant's product. Only active products of this store; unknown ids are ignored. */
export async function publicImagesForVariants(db: Db, store: PublicStoreRef, variantIds: string[]): Promise<Record<string, PublicImage>> {
  const ids = [...new Set(variantIds)].filter((x) => uuid.safeParse(x).success).slice(0, 50);
  if (ids.length === 0) return {};
  const vs = await db
    .select({ variantId: variants.id, productId: variants.productId })
    .from(variants)
    .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
    .where(and(eq(variants.tenantId, store.tenantId), eq(variants.storeId, store.id), inArray(variants.id, ids), eq(products.status, "active")));
  const images = await publicImagesByProduct(db, store, vs.map((v) => v.productId));
  const out: Record<string, PublicImage> = {};
  for (const v of vs) {
    const list = images.get(v.productId) ?? [];
    const img = list.find((i) => i.variantId === v.variantId) ?? list[0];
    if (img) out[v.variantId] = img;
  }
  return out;
}

/** One public image for a stored asset (blog covers). Same shape as product images; the caller supplies the alt text. */
export async function publicImageForAsset(db: Db, store: PublicStoreRef, assetId: string, alt: string): Promise<PublicImage | null> {
  const [a] = await db
    .select({ kind: mediaAssets.kind })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.tenantId, store.tenantId), eq(mediaAssets.storeId, store.id), eq(mediaAssets.id, assetId), isNotNull(mediaAssets.keptAt)))
    .limit(1);
  if (!a) return null;
  const sources = toSources(assetId, (await renditionsFor(db, { tenantId: store.tenantId, storeId: store.id }, [assetId])).get(assetId) ?? []);
  const main = pickRendition(sources, 800);
  if (!main) return null;
  return { alt, width: main.width, height: main.height, src: main.url, srcSet: sources.map((x) => `${x.url} ${x.width}w`).join(", "), variantId: null, kind: a.kind };
}

/** Photos the merchant can choose as a blog cover: kept photos of this store, newest first. Bounded. */
export async function listCoverChoices(db: Db, ctx: TenantContext, storeId: string): Promise<{ id: string; thumbUrl: string; label: string }[]> {
  authorize(ctx, "blog.write");
  const store = await nativeStore(db, ctx, storeId);
  const rows = await db
    .select({ id: mediaAssets.id, kind: mediaAssets.kind })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.tenantId, ctx.tenantId), eq(mediaAssets.storeId, store.id), isNotNull(mediaAssets.keptAt)))
    .orderBy(sql`${mediaAssets.createdAt} desc`)
    .limit(24);
  const rs = await renditionsFor(db, { tenantId: ctx.tenantId, storeId: store.id }, rows.map((r) => r.id));
  return rows.flatMap((r) => {
    const thumb = toSources(r.id, rs.get(r.id) ?? [])[0];
    return thumb ? [{ id: r.id, thumbUrl: thumb.url, label: MEDIA_KIND_LABEL[r.kind] }] : [];
  });
}
