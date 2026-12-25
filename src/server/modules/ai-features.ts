/**
 * Industry AI features of a store: what the store's industry brings, its truthful state
 * (Available / Needs AI key / Planned), the per-store switches, and the shopper-facing virtual try-on.
 *
 * Try-on privacy rules (enforced here, not in the UI):
 * - runs only with the shopper's explicit consent flag on the request;
 * - the shopper's photo exists only in memory for the duration of the request: it is never written to the
 *   database, disk, logs, audit trail or usage ledger, and is never used for anything else;
 * - the result is returned to the shopper's browser and not stored on the server;
 * - off by default, per store; rate limited by the caller; capped per store per day and per organization per month.
 */
import { and, eq } from "drizzle-orm";
import { recordImageUsage, reserveImageUse } from "@/server/ai/image-usage";
import { resolveTenantAiProvider } from "@/server/ai/tenant-provider";
import type { Db } from "@/server/db/factory";
import { mediaAssets, productMedia, products, storeAiFeatures, type Store } from "@/server/db/schema";
import { normaliseImage } from "@/server/media/image";
import { imageProviderFor } from "@/server/studio/http";
import { StudioProviderError, type StudioDirection } from "@/server/studio/types";
import { authorize, can, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError, isDomainError } from "./errors";
import { ADDON_STATE_LABEL, TRY_ON_KEY, addOnState, getAiAddOn, otherIndustryAddOns, resolveIndustryAi, type AiAddOnDef, type AiAddOnState } from "./industry-ai";
import { readAssetBytes } from "./media";
import { getStore } from "./stores";
import { storeLineage } from "./studio";

export const TRY_ON_FEATURE_KEY = "apparel.virtual_try_on";
export const TRY_ON_MAX_BYTES = 6 * 1024 * 1024;
export const TRY_ON_RESULT_LABEL = "AI preview — actual fit may differ";
export const DEFAULT_DAILY_CAP = 50;

/** Lives with the feature (apparel), not in core studio code. */
const TRY_ON_DIRECTION: StudioDirection = {
  key: "apparel_try_on",
  label: "Virtual try-on",
  description: "Preview of the shopper wearing the garment.",
  rawPrompt: true,
  prompt:
    "The first image is a garment sold by a store. The second image is a photo of a shopper. Create one realistic picture of the same person from the second image wearing the garment from the first image. " +
    "Keep the garment's colour, pattern, text and shape exactly as in the first image. Keep the person's face, body shape, skin tone, hair and pose unchanged. " +
    "Do not make the person look slimmer, taller or different. Plain neutral background. No text or watermark.",
};

export interface AiFeatureView {
  def: AiAddOnDef;
  state: AiAddOnState;
  stateLabel: string;
  /** Merchant switch (only for toggle-able add-ons). */
  enabled: boolean;
  dailyCap: number;
  /** Shoppers can use it right now. */
  live: boolean;
}

export interface AiFeaturesOverview {
  storeId: string;
  industryName: string;
  configured: { text: boolean; image: boolean };
  features: AiFeatureView[];
  otherIndustries: { industryName: string; def: AiAddOnDef; stateLabel: string }[];
  canManage: boolean;
}

export async function getAiFeaturesOverview(db: Db, ctx: TenantContext, storeId: string): Promise<AiFeaturesOverview> {
  authorize(ctx, "store.read");
  const store = await getStore(db, ctx, storeId);
  const lineage = await storeLineage(db, ctx.tenantId, store.id);
  const industry = resolveIndustryAi(lineage);
  const [text, image] = await Promise.all([resolveTenantAiProvider(db, ctx, "text"), resolveTenantAiProvider(db, ctx, "image")]);
  const configured = { text: text.configured, image: image.configured };
  const rows = await db.select().from(storeAiFeatures).where(and(eq(storeAiFeatures.tenantId, ctx.tenantId), eq(storeAiFeatures.storeId, store.id)));
  const byKey = new Map(rows.map((r) => [r.featureKey, r]));
  return {
    storeId: store.id,
    industryName: industry.industryName,
    configured,
    features: industry.addOns.map((def) => {
      const state = addOnState(def, configured);
      const row = byKey.get(def.key);
      const enabled = def.merchantToggle ? Boolean(row?.enabled) : state === "available";
      return { def, state, stateLabel: ADDON_STATE_LABEL[state], enabled, dailyCap: row?.dailyCap ?? DEFAULT_DAILY_CAP, live: enabled && state === "available" };
    }),
    otherIndustries: otherIndustryAddOns(lineage).map((o) => ({ industryName: o.industryName, def: o.addOn, stateLabel: ADDON_STATE_LABEL[addOnState(o.addOn, configured)] })),
    canManage: can(ctx.role, "ai.manage"),
  };
}

/** Switches a shopper-facing add-on on or off for one store. Only add-ons of the store's industry that are built. */
export async function setAiFeature(db: Db, ctx: TenantContext, storeId: string, featureKey: string, input: { enabled: boolean; dailyCap?: number }): Promise<void> {
  authorize(ctx, "ai.manage");
  const store = await getStore(db, ctx, storeId);
  const def = getAiAddOn(featureKey);
  const industry = resolveIndustryAi(await storeLineage(db, ctx.tenantId, store.id));
  if (!def || !industry.addOns.some((x) => x.key === featureKey)) throw new DomainError("not_found", "That feature is not part of this store's industry.");
  if (def.status !== "available" || def.requiresComplianceReview) throw new DomainError("validation", "This feature is planned and cannot be switched on yet.");
  if (!def.merchantToggle) throw new DomainError("validation", "This feature has no switch.");
  const dailyCap = input.dailyCap ?? DEFAULT_DAILY_CAP;
  if (!Number.isInteger(dailyCap) || dailyCap < 1 || dailyCap > 10_000) throw new DomainError("validation", "Enter a daily limit between 1 and 10,000.", { dailyCap: "Enter a number between 1 and 10,000." });
  if (input.enabled) {
    const need = def.requires === "text_ai" ? "text" : "image";
    if (def.requires !== "none" && !(await resolveTenantAiProvider(db, ctx, need)).configured) {
      throw new DomainError("validation", "Add an AI key that supports this feature first. Nothing was switched on.");
    }
  }
  const now = new Date();
  await db
    .insert(storeAiFeatures)
    .values({ tenantId: ctx.tenantId, storeId: store.id, featureKey, enabled: input.enabled, dailyCap, updatedBy: ctx.userId, updatedAt: now })
    .onConflictDoUpdate({ target: [storeAiFeatures.storeId, storeAiFeatures.featureKey], set: { enabled: input.enabled, dailyCap, updatedBy: ctx.userId, updatedAt: now }, setWhere: eq(storeAiFeatures.tenantId, ctx.tenantId) });
  await recordAudit(db, { tenantId: ctx.tenantId, storeId: store.id, actorType: "user", actorId: ctx.userId, action: input.enabled ? "ai_feature.enabled" : "ai_feature.disabled", targetType: "ai_feature", targetId: featureKey, summary: { dailyCap } });
}

type PublicStoreRef = Pick<Store, "id" | "tenantId">;

/** True only when shoppers can really use try-on: industry has it, merchant switched it on, image provider configured. */
export async function isTryOnLive(db: Db, store: PublicStoreRef): Promise<boolean> {
  const [row] = await db
    .select({ enabled: storeAiFeatures.enabled })
    .from(storeAiFeatures)
    .where(and(eq(storeAiFeatures.tenantId, store.tenantId), eq(storeAiFeatures.storeId, store.id), eq(storeAiFeatures.featureKey, TRY_ON_KEY)))
    .limit(1);
  if (!row?.enabled) return false;
  if (!resolveIndustryAi(await storeLineage(db, store.tenantId, store.id)).addOns.some((x) => x.key === TRY_ON_KEY)) return false;
  return (await resolveTenantAiProvider(db, store, "image")).configured;
}

export interface TryOnResult {
  /** WebP bytes of the preview. Returned to the shopper only; never stored. */
  image: Buffer;
  label: string;
}

/**
 * Public try-on for one active product of a server-resolved store. The caller rate limits per client.
 * Anything not allowed reads as "not available" so the endpoint reveals nothing about store settings.
 */
export async function runTryOn(db: Db, store: PublicStoreRef, input: { productSlug: string; photo: Uint8Array; consent: boolean; now?: Date }): Promise<TryOnResult> {
  if (input.consent !== true) throw new DomainError("validation", "Please agree to how your photo is used before continuing.");
  const unavailable = new DomainError("not_found", "Try-on is not available for this product.");
  if (!(await isTryOnLive(db, store))) throw unavailable;
  const slug = input.productSlug.replace(/[^a-z0-9-]/g, "").slice(0, 80);
  const [p] = await db
    .select({ assetId: productMedia.assetId })
    .from(products)
    .innerJoin(productMedia, and(eq(productMedia.tenantId, products.tenantId), eq(productMedia.storeId, products.storeId), eq(productMedia.productId, products.id), eq(productMedia.isPrimary, true)))
    .innerJoin(mediaAssets, and(eq(mediaAssets.tenantId, products.tenantId), eq(mediaAssets.storeId, products.storeId), eq(mediaAssets.id, productMedia.assetId)))
    .where(and(eq(products.tenantId, store.tenantId), eq(products.storeId, store.id), eq(products.slug, slug), eq(products.status, "active")))
    .limit(1);
  if (!slug || !p) throw unavailable;

  const now = input.now ?? new Date();
  const [feature] = await db.select().from(storeAiFeatures).where(and(eq(storeAiFeatures.tenantId, store.tenantId), eq(storeAiFeatures.storeId, store.id), eq(storeAiFeatures.featureKey, TRY_ON_KEY))).limit(1);
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const busy = new DomainError("limit_reached", "Try-on has reached its limit for now. Please try again later.");
  const res = await resolveTenantAiProvider(db, store, "image");
  if (!res.configured) throw unavailable;
  const provider = imageProviderFor(res);

  // In memory only: validated, turned upright, metadata (location, device) removed, downsized.
  const shopper = (await normaliseImage(input.photo, { maxBytes: TRY_ON_MAX_BYTES, labels: [800] })).renditions[0]!.bytes;
  const garment = await readAssetBytes(db, { tenantId: store.tenantId, storeId: store.id }, p.assetId, 800);

  const requestId = `tryon:${crypto.randomUUID()}`;
  const usage = { tenantId: store.tenantId, storeId: store.id, userId: null, requestId, featureKey: TRY_ON_FEATURE_KEY, provider: provider.id, merchantKey: res.source === "tenant" };
  try {
    await reserveImageUse(db, usage, { now, daily: { since: dayStart, cap: feature?.dailyCap ?? DEFAULT_DAILY_CAP } });
  } catch (e) {
    if (isDomainError(e) && e.code === "limit_reached") throw busy; // shoppers never see the merchant's account limits
    throw e;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  let metered = false;
  try {
    const out = await provider.generate({ source: { bytes: garment.bytes, mime: "image/webp" }, references: [{ bytes: shopper, mime: "image/webp" }], direction: TRY_ON_DIRECTION, signal: controller.signal });
    // Counted as soon as the provider answered: it was billed even if the picture turns out unusable.
    await recordImageUsage(db, { ...usage, model: out.model, ok: true, inputUnits: out.inputUnits, outputUnits: out.outputUnits, now });
    metered = true;
    const image = (await normaliseImage(out.image, { maxBytes: 30 * 1024 * 1024, labels: [800] }).catch(() => {
      throw new StudioProviderError("malformed");
    })).renditions[0]!.bytes;
    return { image, label: TRY_ON_RESULT_LABEL };
  } catch (e) {
    if (!metered) await recordImageUsage(db, { ...usage, ...(e instanceof StudioProviderError && e.billed ? { ...e.billed, ok: true } : { model: null, ok: false, inputUnits: 0, outputUnits: 0 }), errorCategory: e instanceof StudioProviderError ? e.category : "internal", now });
    if (e instanceof StudioProviderError) {
      throw new DomainError("unavailable", e.category === "policy" ? "That photo could not be used. Try a different photo." : "The preview could not be made right now. Please try again in a moment.");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
