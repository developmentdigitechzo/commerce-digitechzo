import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import type { Db } from "@/server/db/factory";
import { aiUsage, mediaAssets, mediaBlobs, mediaRenditions, productMedia, productStudioDrafts, stores, studioJobItems, studioJobs, type Role, type Store } from "@/server/db/schema";
import { setTenantAiProviderResolver, type TenantAiResolution } from "@/server/ai/tenant-provider";
import { createNativeStore } from "@/server/modules/stores";
import { applyTemplate } from "@/server/modules/store-config";
import { createProduct, createVariant, updateProduct } from "@/server/modules/catalogue";
import { getPublicProduct, listPublicProducts } from "@/server/modules/storefront";
import {
  attachProductImages,
  changeProductImage,
  deleteMedia,
  getMedia,
  listProductImages,
  publicImagesForVariants,
  resolveRendition,
  tenantStorageBytes,
  uploadMedia,
} from "@/server/modules/media";
import { IMAGE_RESERVE_UNITS, reserveImageUse } from "@/server/ai/image-usage";
import { setAiLimits } from "@/server/ai/service";
import { getStudioJob, getStudioOptions, retryStudioJob, runNextStudioItem, runStudioJob, startStudioJob } from "@/server/modules/studio";
import { draftProductCopy } from "@/server/modules/product-copy";
import { completeStudioDraft, createStudioDraft, listOpenStudioDrafts, discardStudioDraft, getStudioDraft, saveSizeGuide, saveStudioDraft } from "@/server/modules/product-studio";
import { TRY_ON_RESULT_LABEL, getAiFeaturesOverview, isTryOnLive, runTryOn, setAiFeature } from "@/server/modules/ai-features";
import { TRY_ON_KEY } from "@/server/modules/industry-ai";
import { getTenantUsage } from "@/server/modules/usage-limits";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
afterEach(() => {
  setTenantAiProviderResolver(null);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label: string, apparel = false) {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, profile);
  if (apparel) await applyTemplate(db, ctx, store.id, { templateId: "apparel-fashion", expectedVersion: 1 });
  return { ctx, store };
}
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
const photo = (w = 1200, h = 900, colour = { r: 30, g: 90, b: 160 }) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 235, g: 230, b: 220 } } })
    .composite([{ input: { create: { width: Math.round(w / 3), height: Math.round(h / 2), channels: 3, background: colour } }, gravity: "centre" }])
    .jpeg()
    .toBuffer();

const imageKey: TenantAiResolution = { configured: true, source: "tenant", kind: "gemini", apiKey: "test-key-not-real", model: "image-model-test" };
const forTenant = (tenantId: string, res: TenantAiResolution) => setTenantAiProviderResolver(async (_db, t) => (t === tenantId ? res : { configured: false, reason: "not_configured" }));

/** Stubs global fetch with a Gemini-shaped reply. Nothing leaves the process. */
async function stubGemini(opts: { failOn?: (n: number) => number | null } = {}) {
  const png = (await sharp({ create: { width: 640, height: 640, channels: 3, background: { r: 250, g: 250, b: 250 } } }).png().toBuffer()).toString("base64");
  const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
  const fn = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: String(init?.body ?? "") });
    const status = opts.failOn?.(calls.length) ?? null;
    if (status) return new Response("{}", { status });
    return Response.json({ candidates: [{ content: { parts: [{ inlineData: { data: png } }] } }], usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 1290 } });
  });
  vi.stubGlobal("fetch", fn);
  return { calls, fn };
}

async function productWithPhoto(ctx: Awaited<ReturnType<typeof setup>>["ctx"], store: Store, name: string) {
  const p = await createProduct(db, ctx, store.id, { name, basePriceMinor: 49900, status: "active", categoryId: null });
  const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: `${name.replace(/\W/g, "").toUpperCase()}-1`, title: "Default", initialStock: 5, trackStock: true });
  const media = await uploadMedia(db, ctx, store.id, await photo());
  await attachProductImages(db, ctx, store.id, p.id, [{ assetId: media.id, altText: "" }]);
  return { p, variant, media };
}

describe("media library", () => {
  it("stores bounded renditions, measures storage and serves them only to the right viewers", async () => {
    const { ctx, store } = await setup("ml");
    const media = await uploadMedia(db, ctx, store.id, await photo(2400, 1800));
    expect(media).toMatchObject({ kind: "original", width: 1600, height: 1200 });
    const rs = await db.select().from(mediaRenditions).where(eq(mediaRenditions.assetId, media.id));
    expect(rs.map((r) => r.label).sort((a, b) => a - b)).toEqual([320, 800, 1600]);
    expect(rs.every((r) => r.tenantId === ctx.tenantId && r.storage === "database")).toBe(true);
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, media.id));
    expect(asset).toMatchObject({ isProtected: true, kind: "original", tenantId: ctx.tenantId, storeId: store.id });
    const total = rs.reduce((n, r) => n + r.bytes, 0);
    expect(await tenantStorageBytes(db, ctx.tenantId)).toBe(total);
    const usage = await getTenantUsage(db, ctx);
    expect(JSON.stringify(usage)).toContain(`"value":${total}`);

    // Not attached to a public product: a signed-out visitor gets nothing; the owner can preview it.
    expect(await resolveRendition(db, media.id, 800, null)).toBeNull();
    const mine = await resolveRendition(db, media.id, 800, ctx);
    expect(mine).toMatchObject({ isPublic: false, contentType: "image/webp" });
    expect(mine!.bytes!.length).toBeGreaterThan(100);
    expect(await resolveRendition(db, media.id, 999, ctx)).toBeNull();
    expect(await resolveRendition(db, "not-a-uuid", 800, ctx)).toBeNull();
  });

  it("rejects non-images and never trusts a declared type", async () => {
    const { ctx, store } = await setup("bad");
    await expect(uploadMedia(db, ctx, store.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).rejects.toMatchObject({ code: "validation" });
    await expect(uploadMedia(db, ctx, store.id, Buffer.from("%PDF-1.7 ..............."))).rejects.toMatchObject({ code: "validation" });
    expect(await db.select().from(mediaAssets).where(eq(mediaAssets.storeId, store.id))).toHaveLength(0);
  });

  it("enforces the per-organization storage cap", async () => {
    const { ctx, store } = await setup("cap");
    const first = await uploadMedia(db, ctx, store.id, await photo());
    const used = await tenantStorageBytes(db, ctx.tenantId);
    vi.stubEnv("MEDIA_TENANT_MAX_BYTES", String(used + 100));
    await expect(uploadMedia(db, ctx, store.id, await photo(1300, 900))).rejects.toMatchObject({ code: "limit_reached" });
    expect(await tenantStorageBytes(db, ctx.tenantId)).toBe(used);
    await deleteMedia(db, ctx, store.id, first.id);
    expect(await tenantStorageBytes(db, ctx.tenantId)).toBe(0);
    expect(await db.select().from(mediaBlobs).where(eq(mediaBlobs.tenantId, ctx.tenantId))).toHaveLength(0);
  });

  it("enforces roles on the server", async () => {
    const { ctx, store } = await setup("role");
    const bytes = await photo();
    for (const role of ["staff", "analyst"] as const) {
      await expect(uploadMedia(db, asRole(ctx, role), store.id, bytes)).rejects.toMatchObject({ code: "forbidden" });
    }
    const media = await uploadMedia(db, asRole(ctx, "manager"), store.id, bytes);
    await expect(deleteMedia(db, asRole(ctx, "staff"), store.id, media.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(startStudioJob(db, asRole(ctx, "staff"), store.id, { sourceAssetId: media.id, idempotencyKey: "role-check-1", mode: "local" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(setAiFeature(db, asRole(ctx, "manager"), store.id, TRY_ON_KEY, { enabled: true })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("product images on the storefront", () => {
  it("attaches, orders, describes and publishes images; unpublished products stay private", async () => {
    const { ctx, store } = await setup("pi");
    const { p, variant, media } = await productWithPhoto(ctx, store, "Linen Shirt");
    const second = await uploadMedia(db, ctx, store.id, await photo(900, 1200, { r: 160, g: 40, b: 40 }));
    await attachProductImages(db, ctx, store.id, p.id, [{ assetId: second.id, altText: "Back of the shirt" }]);
    let images = await listProductImages(db, ctx, store.id, p.id);
    expect(images.map((i) => [i.assetId, i.isPrimary, i.position])).toEqual([[media.id, true, 0], [second.id, false, 1]]);

    await changeProductImage(db, ctx, store.id, p.id, images[1]!.id, { op: "primary" });
    await changeProductImage(db, ctx, store.id, p.id, images[1]!.id, { op: "move", direction: "up" });
    await changeProductImage(db, ctx, store.id, p.id, images[0]!.id, { op: "variant", variantId: variant.id });
    images = await listProductImages(db, ctx, store.id, p.id);
    expect(images.map((i) => i.assetId)).toEqual([second.id, media.id]);
    expect(images.filter((i) => i.isPrimary).map((i) => i.assetId)).toEqual([second.id]);

    const card = (await listPublicProducts(db, store, {})).items.find((c) => c.slug === p.slug)!;
    expect(card.image).toMatchObject({ alt: "Back of the shirt", width: expect.any(Number), height: expect.any(Number) });
    expect(card.image!.src).toBe(`/api/media/${second.id}/800`);
    expect(card.image!.srcSet).toContain("320w");
    const pub = (await getPublicProduct(db, store, p.slug))!;
    expect(pub.images).toHaveLength(2);
    // No description entered: the product name is read out instead.
    expect(pub.images!.find((i) => i.variantId === variant.id)!.alt).toBe("Linen Shirt");
    expect((await publicImagesForVariants(db, store, [variant.id, "junk"]))[variant.id]!.src).toContain(media.id);

    // Shoppers get images only once the store itself is live.
    expect(await resolveRendition(db, second.id, 800, null)).toBeNull();
    await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
    const served = await resolveRendition(db, second.id, 800, null);
    expect(served).toMatchObject({ isPublic: true });
    expect(served!.bytes!.length).toBeGreaterThan(100);
    expect((await resolveRendition(db, second.id, 800, null, served!.etag))!.bytes).toBeNull();

    await updateProduct(db, ctx, store.id, p.id, { status: "draft" });
    expect(await resolveRendition(db, second.id, 800, null)).toBeNull();
    expect(await publicImagesForVariants(db, store, [variant.id])).toEqual({});

    await changeProductImage(db, ctx, store.id, p.id, images[0]!.id, { op: "remove" });
    images = await listProductImages(db, ctx, store.id, p.id);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ assetId: media.id, isPrimary: true, position: 0 });
  });

  it("caps images per product", async () => {
    const { ctx, store } = await setup("max");
    const { p, media } = await productWithPhoto(ctx, store, "Cap Test");
    await expect(attachProductImages(db, ctx, store.id, p.id, Array.from({ length: 13 }, () => ({ assetId: media.id, altText: "" })))).rejects.toMatchObject({ code: "validation" });
    expect(await listProductImages(db, ctx, store.id, p.id)).toHaveLength(1);
  });
});

describe("tenant isolation", () => {
  it("treats another organization's media, jobs, drafts and products as missing", async () => {
    const a = await setup("isoA", true);
    const b = await setup("isoB", true);
    const { p, media } = await productWithPhoto(a.ctx, a.store, "Private Kurta");
    const job = await runStudioJob(db, a.ctx, a.store.id, (await startStudioJob(db, a.ctx, a.store.id, { sourceAssetId: media.id, idempotencyKey: "iso-job-0001", mode: "local" })).id);
    const draft = await createStudioDraft(db, a.ctx, a.store.id);

    // B using its own store id and A's object ids.
    await expect(getMedia(db, b.ctx, b.store.id, media.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(deleteMedia(db, b.ctx, b.store.id, media.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(startStudioJob(db, b.ctx, b.store.id, { sourceAssetId: media.id, idempotencyKey: "iso-job-0002", mode: "local" })).rejects.toMatchObject({ code: "not_found" });
    await expect(getStudioJob(db, b.ctx, b.store.id, job.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(runNextStudioItem(db, b.ctx, b.store.id, job.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getStudioDraft(db, b.ctx, b.store.id, draft.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(saveStudioDraft(db, b.ctx, b.store.id, draft.id, { name: "x" })).rejects.toMatchObject({ code: "not_found" });
    const bp = await createProduct(db, b.ctx, b.store.id, { name: "B Product", basePriceMinor: 100, status: "draft", categoryId: null });
    await expect(attachProductImages(db, b.ctx, b.store.id, bp.id, [{ assetId: media.id, altText: "" }])).rejects.toMatchObject({ code: "not_found" });
    await expect(attachProductImages(db, b.ctx, b.store.id, p.id, [{ assetId: media.id, altText: "" }])).rejects.toMatchObject({ code: "not_found" });
    // B using A's store id.
    await expect(getMedia(db, b.ctx, a.store.id, media.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(uploadMedia(db, b.ctx, a.store.id, await photo())).rejects.toMatchObject({ code: "not_found" });
    await expect(listProductImages(db, b.ctx, a.store.id, p.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getAiFeaturesOverview(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(saveSizeGuide(db, b.ctx, b.store.id, p.id, { unit: "cm", measures: ["Chest"], rows: [{ size: "M", values: ["96"] }] })).rejects.toMatchObject({ code: "not_found" });

    // A private (unattached) asset of A is not served to B's signed-in user either.
    const loose = job.items[0]!.result!;
    expect(await resolveRendition(db, loose.id, 800, b.ctx)).toBeNull();
    expect(await resolveRendition(db, loose.id, 800, a.ctx)).not.toBeNull();
    // B's storefront never lists A's images.
    expect(await publicImagesForVariants(db, b.store, (await getPublicProduct(db, a.store, p.slug))!.variants.map((v) => v.id))).toEqual({});
    expect(await tenantStorageBytes(db, b.ctx.tenantId)).toBe(0);
  });
});

describe("studio jobs: local provider", () => {
  it("makes five Enhanced images with provenance, is idempotent, and costs nothing", async () => {
    const { ctx, store } = await setup("job");
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const input = { sourceAssetId: media.id, idempotencyKey: "enh-job-0001", mode: "local" as const };
    const started = await startStudioJob(db, ctx, store.id, input);
    expect(started).toMatchObject({ status: "queued", provider: "local", resultLabel: "Enhanced", hasWork: true, counts: { total: 5, completed: 0, failed: 0, pending: 5 } });
    expect((await startStudioJob(db, ctx, store.id, input)).id).toBe(started.id);
    expect(await db.select().from(studioJobs).where(eq(studioJobs.storeId, store.id))).toHaveLength(1);
    // The same key for another photo is a different request, not a replay.
    const other = await uploadMedia(db, ctx, store.id, await photo());
    await expect(startStudioJob(db, ctx, store.id, { ...input, sourceAssetId: other.id })).rejects.toMatchObject({ code: "conflict" });

    const one = await runNextStudioItem(db, ctx, store.id, started.id);
    expect(one).toMatchObject({ status: "in_progress", counts: { completed: 1, pending: 4 } });
    // State is persisted: a fresh read (as after a page refresh) shows the same thing.
    expect(await getStudioJob(db, ctx, store.id, started.id)).toMatchObject({ status: "in_progress", counts: { completed: 1 } });

    const done = await runStudioJob(db, ctx, store.id, started.id);
    expect(done).toMatchObject({ status: "completed", hasWork: false, counts: { total: 5, completed: 5, failed: 0, pending: 0 } });
    const again = await runNextStudioItem(db, ctx, store.id, started.id);
    expect(again.counts.completed).toBe(5);

    const results = await db.select().from(mediaAssets).where(and(eq(mediaAssets.storeId, store.id), eq(mediaAssets.sourceAssetId, media.id)));
    expect(results).toHaveLength(5);
    for (const r of results) {
      expect(r).toMatchObject({ kind: "enhanced", isProtected: false, keptAt: null, tenantId: ctx.tenantId });
      expect(r.provenance).toMatchObject({ provider: "local", model: null, jobId: started.id });
      expect(typeof r.provenance!.direction).toBe("string");
      expect(Number.isNaN(Date.parse(r.provenance!.producedAt))).toBe(false);
    }
    expect(new Set(results.map((r) => r.provenance!.direction)).size).toBe(5);
    // The original is untouched.
    const [orig] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, media.id));
    expect(orig).toMatchObject({ kind: "original", isProtected: true, contentHash: (await db.select().from(mediaAssets).where(eq(mediaAssets.id, media.id)))[0]!.contentHash });
    expect(await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId))).toHaveLength(0);
  });

  it("refuses AI images when no key is configured and sends nothing", async () => {
    const { ctx, store } = await setup("nokey", true);
    const { fn } = await stubGemini();
    const media = await uploadMedia(db, ctx, store.id, await photo());
    expect((await getStudioOptions(db, ctx, store.id)).ai).toMatchObject({ configured: false, providerId: null });
    await expect(startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "ai-nokey-0001", mode: "ai" })).rejects.toMatchObject({ code: "unavailable" });
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("studio jobs: AI provider (mocked HTTP)", () => {
  it("round trips with pack directions, labels results AI generated and records usage", async () => {
    const { ctx, store } = await setup("ai", true);
    forTenant(ctx.tenantId, imageKey);
    const { calls } = await stubGemini();
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const options = await getStudioOptions(db, ctx, store.id);
    expect(options.ai).toMatchObject({ configured: true, providerId: "gemini-image" });
    expect(options.ai.directions.map((d) => d.key)).toContain("apparel_on_model");
    expect(JSON.stringify(options)).not.toContain("test-key-not-real");

    const job = await runStudioJob(db, ctx, store.id, (await startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "ai-job-00001", mode: "ai", directions: options.ai.directions.slice(0, 3).map((d) => d.key) })).id);
    expect(job).toMatchObject({ status: "completed", provider: "gemini-image", resultLabel: "AI generated", counts: { total: 3, completed: 3 } });
    expect(calls).toHaveLength(3);
    expect(calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/image-model-test:generateContent");
    expect(calls[0]!.headers["x-goog-api-key"]).toBe("test-key-not-real");
    expect(calls[0]!.url).not.toContain("test-key-not-real");
    // The product accuracy rule is part of every prompt.
    expect(calls[0]!.body.toLowerCase()).toContain("keep the product in the photo exactly as it is");

    const results = await db.select().from(mediaAssets).where(and(eq(mediaAssets.storeId, store.id), eq(mediaAssets.sourceAssetId, media.id)));
    expect(results.every((r) => r.kind === "ai_generated" && r.provenance!.provider === "gemini-image" && r.provenance!.model === "image-model-test")).toBe(true);
    const ledger = await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId));
    expect(ledger).toHaveLength(3);
    expect(ledger.every((l) => l.operation === "image_edit" && l.storeId === store.id && l.model === "image-model-test" && l.featureKey === "studio.image")).toBe(true);
    expect(ledger.reduce((n, l) => n + l.outputUnits, 0)).toBe(3 * 1290);
    expect(JSON.stringify(ledger)).not.toContain("test-key-not-real");
  });

  it("ends partially completed when one image fails, and a retry only redoes the failed one", async () => {
    const { ctx, store } = await setup("part", true);
    forTenant(ctx.tenantId, imageKey);
    // Second direction gets a permanent error on every attempt until the retry.
    let failing = true;
    const stub = await stubGemini({ failOn: (n) => (failing && n === 2 ? 400 : null) });
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const started = await startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "ai-part-0001", mode: "ai", directions: (await getStudioOptions(db, ctx, store.id)).ai.directions.slice(0, 3).map((d) => d.key) });
    const job = await runStudioJob(db, ctx, store.id, started.id);
    expect(job).toMatchObject({ status: "partially_completed", hasWork: false, counts: { total: 3, completed: 2, failed: 1, pending: 0 } });
    expect(job.items.find((i) => i.status === "failed")).toMatchObject({ result: null, errorCategory: expect.any(String) });
    const failedRows = (await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId))).filter((l) => l.status === "failed");
    expect(failedRows.length).toBeGreaterThanOrEqual(1);

    failing = false;
    const before = stub.calls.length;
    const retried = await runStudioJob(db, ctx, store.id, (await retryStudioJob(db, ctx, store.id, started.id)).id);
    expect(retried).toMatchObject({ status: "completed", counts: { completed: 3, failed: 0 } });
    expect(stub.calls.length - before).toBe(1);
  });

  it("fails honestly when the provider rejects the key, and respects the monthly image cap", async () => {
    const { ctx, store } = await setup("fail", true);
    forTenant(ctx.tenantId, imageKey);
    await stubGemini({ failOn: () => 401 });
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const job = await runStudioJob(db, ctx, store.id, (await startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "ai-fail-0001", mode: "ai" })).id);
    expect(["failed", "needs_attention"]).toContain(job.status);
    expect(job.counts.completed).toBe(0);
    expect(await db.select().from(mediaAssets).where(and(eq(mediaAssets.storeId, store.id), eq(mediaAssets.kind, "ai_generated")))).toHaveLength(0);

    vi.stubEnv("AI_IMAGE_MONTHLY_CAP", "0");
    await expect(startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "ai-fail-0002", mode: "ai" })).rejects.toMatchObject({ code: "limit_reached" });
  });

  it("reclaims a stuck item after its lease and stops after the attempt limit", async () => {
    const { ctx, store } = await setup("lease");
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const started = await startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "lease-job-001", mode: "local" });
    const [item] = await db.select().from(studioJobItems).where(eq(studioJobItems.jobId, started.id)).limit(1);
    // Simulate a worker that claimed the item and died.
    await db.update(studioJobItems).set({ status: "in_progress", attempts: 2, leaseUntil: new Date(Date.now() - 1000) }).where(eq(studioJobItems.id, item!.id));
    const done = await runStudioJob(db, ctx, store.id, started.id);
    expect(done.status).toBe("partially_completed");
    expect(done.counts).toMatchObject({ completed: 4, failed: 1, pending: 0 });
  });
});

describe("product copy", () => {
  it("writes a template draft with no AI key and falls back truthfully when AI was asked for", async () => {
    const { ctx, store } = await setup("copy", true);
    const facts = { name: "Blue block-print kurta", productType: "Kurta", facts: ["Side pockets"], attributes: { fit: "Relaxed" } };
    const t = await draftProductCopy(db, ctx, store.id, facts, "template");
    expect(t).toMatchObject({ source: "template", label: "Template draft", note: null });
    const fallback = await draftProductCopy(db, ctx, store.id, facts, "ai");
    expect(fallback).toMatchObject({ source: "template", label: "Template draft" });
    expect(fallback.note).toBeTruthy();
    expect(await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId))).toHaveLength(0);
    await expect(draftProductCopy(db, asRole(ctx, "staff"), store.id, facts, "template")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("uses the organization's text model through the gateway, guards claims and records usage", async () => {
    const { ctx, store } = await setup("copyai", true);
    forTenant(ctx.tenantId, { configured: true, source: "tenant", kind: "openai-compatible", apiKey: "text-key-not-real", baseUrl: "https://llm.example.test/v1", model: "text-model-test" });
    const reply = { title: "Blue block-print kurta", description: "A relaxed kurta in 100% organic cotton.", features: ["Side pockets"], metaTitle: "Blue block-print kurta", metaDescription: "A relaxed blue kurta with side pockets.", altText: "Blue kurta", attributes: { fabric: "Organic cotton" } };
    const calls: { url: string; auth: string | null }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
      return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }], usage: { prompt_tokens: 400, completion_tokens: 120 }, model: "text-model-test" });
    }));
    const d = await draftProductCopy(db, ctx, store.id, { name: "Blue block-print kurta", productType: "Kurta", facts: ["Side pockets"], attributes: { fit: "Relaxed" }, requestId: "copy-req-0001" }, "ai");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ url: "https://llm.example.test/v1/chat/completions", auth: "Bearer text-key-not-real" });
    expect(d).toMatchObject({ source: "ai", label: "AI draft", requiresHumanReview: true });
    // The model invented a fabric: it is flagged, and the attribute stays a question.
    expect(d.warnings.join(" ").toLowerCase()).toContain("organic");
    expect(d.attributes.find((a) => a.key === "fabric")).toMatchObject({ status: "needs_answer", value: "" });
    const ledger = await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId));
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ storeId: store.id, featureKey: "product.copy", inputUnits: 400, outputUnits: 120, status: "succeeded", model: "text-model-test", metadata: { billing: "merchant_key" } });
  });
});

describe("guided studio draft", () => {
  it("saves progress, then creates the product with the chosen images only", async () => {
    const { ctx, store } = await setup("flow", true);
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const job = await runStudioJob(db, ctx, store.id, (await startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "flow-job-0001", mode: "local" })).id);
    const picks = [job.items[1]!.result!.id, job.items[3]!.result!.id];
    const draft = await createStudioDraft(db, ctx, store.id);
    const data = { step: 5, sourceAssetId: media.id, jobId: job.id, selected: picks, name: "Blue kurta", title: "Blue block-print kurta", description: "A relaxed kurta.", features: "Side pockets\nHand block printed", attributes: { fit: "Relaxed", bogus_key: "x" }, metaTitle: "Blue kurta", metaDescription: "A relaxed blue kurta.", altText: "Blue kurta on a plain backdrop", price: "499.00", stock: "7", status: "active" };
    await saveStudioDraft(db, ctx, store.id, draft.id, data);
    expect((await getStudioDraft(db, ctx, store.id, draft.id)).data).toMatchObject({ step: 5, selected: picks, price: "499.00" });

    // Nothing is on a product until the merchant saves.
    expect(await db.select().from(productMedia).where(eq(productMedia.storeId, store.id))).toHaveLength(0);
    const { productId } = await completeStudioDraft(db, ctx, store.id, draft.id);
    expect((await completeStudioDraft(db, ctx, store.id, draft.id)).productId).toBe(productId);

    const images = await listProductImages(db, ctx, store.id, productId);
    expect(images.map((i) => i.assetId)).toEqual(picks);
    expect(images.every((i) => i.altText === "Blue kurta on a plain backdrop" && i.media.kind === "enhanced")).toBe(true);
    const pub = (await listPublicProducts(db, store, {})).items.find((c) => c.name === "Blue block-print kurta")!;
    expect(pub.image!.src).toContain(picks[0]);
    const full = (await getPublicProduct(db, store, pub.slug))!;
    expect(full.images).toHaveLength(2);
    expect(full.extras!.features).toEqual(["Side pockets", "Hand block printed"]);
    expect(full.extras!.attributes).toEqual([{ label: "Fit", value: "Relaxed" }]);
    expect(full.variants[0]).toMatchObject({ priceMinor: 49900, title: "Default" });

    // Unchosen candidates are deleted; the original is kept as the protected source of the chosen ones.
    const left = await db.select().from(mediaAssets).where(eq(mediaAssets.storeId, store.id));
    expect(left.filter((a) => a.kind === "enhanced").map((a) => a.id).sort()).toEqual([...picks].sort());
    expect(left.find((a) => a.id === media.id)).toMatchObject({ kind: "original", isProtected: true });
  });

  it("rejects images that do not belong to the draft's photo, and bad prices, before writing anything", async () => {
    const { ctx, store } = await setup("flow2");
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const other = await uploadMedia(db, ctx, store.id, await photo(1000, 1000, { r: 10, g: 150, b: 60 }));
    const draft = await createStudioDraft(db, ctx, store.id);
    await saveStudioDraft(db, ctx, store.id, draft.id, { sourceAssetId: media.id, selected: [other.id], name: "Thing", price: "10.00" });
    await expect(completeStudioDraft(db, ctx, store.id, draft.id)).rejects.toMatchObject({ code: "validation" });
    await saveStudioDraft(db, ctx, store.id, draft.id, { sourceAssetId: media.id, selected: [media.id], name: "Thing", price: "ten" });
    await expect(completeStudioDraft(db, ctx, store.id, draft.id)).rejects.toMatchObject({ code: "validation" });
    expect((await listPublicProducts(db, store, {})).total).toBe(0);
    await discardStudioDraft(db, ctx, store.id, draft.id);
    await expect(completeStudioDraft(db, ctx, store.id, draft.id)).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("AI features and virtual try-on", () => {
  it("shows truthful states per industry and cannot be switched on without a key", async () => {
    const plain = await setup("featBase");
    const apparel = await setup("featApp", true);
    const base = await getAiFeaturesOverview(db, plain.ctx, plain.store.id);
    expect(base.features.map((f) => f.def.key)).not.toContain(TRY_ON_KEY);
    expect(base.otherIndustries.find((o) => o.def.key === "health_guided_product_finder")).toMatchObject({ stateLabel: "Planned" });

    const o = await getAiFeaturesOverview(db, apparel.ctx, apparel.store.id);
    expect(o.features.find((f) => f.def.key === TRY_ON_KEY)).toMatchObject({ state: "needs_ai_key", stateLabel: "Needs AI key", enabled: false, live: false });
    expect(o.features.find((f) => f.def.key === "product_studio")).toMatchObject({ state: "available" });
    expect(o.features.find((f) => f.def.key === "apparel_size_guide")).toMatchObject({ state: "available" });
    await expect(setAiFeature(db, apparel.ctx, apparel.store.id, TRY_ON_KEY, { enabled: true })).rejects.toMatchObject({ code: "validation" });
    await expect(setAiFeature(db, apparel.ctx, apparel.store.id, "health_guided_product_finder", { enabled: true })).rejects.toMatchObject({ code: expect.stringMatching(/not_found|validation/) });
    await expect(setAiFeature(db, plain.ctx, plain.store.id, TRY_ON_KEY, { enabled: true })).rejects.toMatchObject({ code: "not_found" });
    expect(await isTryOnLive(db, apparel.store)).toBe(false);
  });

  it("needs consent, is off by default, respects the daily cap and stores no shopper photo", async () => {
    const { ctx, store } = await setup("tryon", true);
    forTenant(ctx.tenantId, imageKey);
    const { calls, fn } = await stubGemini();
    const { p } = await productWithPhoto(ctx, store, "Try Kurta");
    const shopper = await sharp({ create: { width: 700, height: 900, channels: 3, background: { r: 90, g: 70, b: 60 } } }).withExif({ IFD0: { Make: "ShopperPhone" } }).jpeg().toBuffer();
    const input = { productSlug: p.slug, photo: shopper, consent: true };

    // Off by default: reads as not available, nothing is sent.
    await expect(runTryOn(db, store, input)).rejects.toMatchObject({ code: "not_found" });
    await setAiFeature(db, ctx, store.id, TRY_ON_KEY, { enabled: true, dailyCap: 2 });
    expect(await isTryOnLive(db, store)).toBe(true);
    await expect(runTryOn(db, store, { ...input, consent: false })).rejects.toMatchObject({ code: "validation" });
    await expect(runTryOn(db, store, { ...input, productSlug: "no-such-product" })).rejects.toMatchObject({ code: "not_found" });
    await expect(runTryOn(db, store, { ...input, photo: Buffer.from("<svg/>") })).rejects.toMatchObject({ code: "validation" });
    expect(fn).not.toHaveBeenCalled();

    const assetsBefore = await db.select().from(mediaAssets).where(eq(mediaAssets.tenantId, ctx.tenantId));
    const blobsBefore = await db.select({ key: mediaBlobs.storageKey }).from(mediaBlobs).where(eq(mediaBlobs.tenantId, ctx.tenantId));
    const out = await runTryOn(db, store, input);
    expect(out.label).toBe(TRY_ON_RESULT_LABEL);
    expect(out.label).toBe("AI preview — actual fit may differ");
    expect((await sharp(out.image).metadata()).format).toBe("webp");
    expect(calls).toHaveLength(1);
    // The shopper's photo is sent without its EXIF data.
    expect(calls[0]!.body).not.toContain(Buffer.from("ShopperPhone").toString("base64").slice(0, 12));

    // No persistence: no new media rows or stored bytes, only a ledger row with no person attached.
    expect(await db.select().from(mediaAssets).where(eq(mediaAssets.tenantId, ctx.tenantId))).toHaveLength(assetsBefore.length);
    expect(await db.select({ key: mediaBlobs.storageKey }).from(mediaBlobs).where(eq(mediaBlobs.tenantId, ctx.tenantId))).toHaveLength(blobsBefore.length);
    const ledger = await db.select().from(aiUsage).where(and(eq(aiUsage.tenantId, ctx.tenantId), eq(aiUsage.featureKey, "apparel.virtual_try_on")));
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ userId: null, storeId: store.id, operation: "image_edit" });

    await runTryOn(db, store, input);
    await expect(runTryOn(db, store, input)).rejects.toMatchObject({ code: "limit_reached" });
    expect(calls).toHaveLength(2);

    // Removing the key takes it away from shoppers immediately.
    setTenantAiProviderResolver(null);
    expect(await isTryOnLive(db, store)).toBe(false);
    expect((await getAiFeaturesOverview(db, ctx, store.id)).features.find((f) => f.def.key === TRY_ON_KEY)).toMatchObject({ enabled: true, live: false, state: "needs_ai_key" });
  });

  it("parallel try-ons cannot jointly pass the daily cap", async () => {
    const { ctx, store } = await setup("tryrace", true);
    forTenant(ctx.tenantId, imageKey);
    const { calls } = await stubGemini();
    const { p } = await productWithPhoto(ctx, store, "Race Kurta");
    await setAiFeature(db, ctx, store.id, TRY_ON_KEY, { enabled: true, dailyCap: 2 });
    const shopper = await sharp({ create: { width: 700, height: 900, channels: 3, background: { r: 90, g: 70, b: 60 } } }).jpeg().toBuffer();
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => runTryOn(db, store, { productSlug: p.slug, photo: shopper, consent: true })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(calls).toHaveLength(2);
    const ledger = await db.select().from(aiUsage).where(and(eq(aiUsage.tenantId, ctx.tenantId), eq(aiUsage.featureKey, "apparel.virtual_try_on")));
    expect(ledger.map((r) => r.status)).toEqual(["succeeded", "succeeded"]);
  });

  it("a retried image is counted, so the monthly cap holds", async () => {
    const { ctx, store } = await setup("retrycap");
    forTenant(ctx.tenantId, imageKey);
    vi.stubEnv("AI_IMAGE_MONTHLY_CAP", "1");
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const direction = (await getStudioOptions(db, ctx, store.id)).ai.directions[0]!.key;
    const start = (n: number) => startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: `retry-cap-${n}`, mode: "ai", directions: [direction] });
    const jobs = [await start(1), await start(2)];
    await stubGemini({ failOn: () => 400 });
    for (const j of jobs) expect((await runStudioJob(db, ctx, store.id, j.id)).status).toBe("failed");
    const { calls } = await stubGemini();
    for (const j of jobs) await retryStudioJob(db, ctx, store.id, j.id);
    expect((await runStudioJob(db, ctx, store.id, jobs[0]!.id)).status).toBe("completed");
    expect((await runStudioJob(db, ctx, store.id, jobs[1]!.id)).status).toBe("needs_attention");
    expect(calls).toHaveLength(1);
    const ledger = await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId));
    expect(ledger.map((r) => r.status).sort()).toEqual(["failed", "failed", "succeeded"]);
  });

  it("full photo storage stops the job before any provider call", async () => {
    const { ctx, store } = await setup("fullstore");
    forTenant(ctx.tenantId, imageKey);
    const { fn } = await stubGemini();
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const direction = (await getStudioOptions(db, ctx, store.id)).ai.directions[0]!.key;
    const job = await startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "full-store-1", mode: "ai", directions: [direction] });
    vi.stubEnv("MEDIA_TENANT_MAX_BYTES", String((await tenantStorageBytes(db, ctx.tenantId)) + 1000)); // a little room is not enough
    expect(await runStudioJob(db, ctx, store.id, job.id)).toMatchObject({ status: "needs_attention", attentionReason: expect.stringContaining("storage is full") });
    expect(fn).not.toHaveBeenCalled();
    expect(await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId))).toHaveLength(0);
  });

  it("images respect the unit cap together with each other and with text calls in flight", async () => {
    const { ctx, store } = await setup("unitcap");
    await setAiLimits(db, ctx, { monthlyUnitCap: IMAGE_RESERVE_UNITS * 2 + 100, alertThresholdPct: 80 });
    const use = (n: number) => reserveImageUse(db, { tenantId: ctx.tenantId, storeId: store.id, userId: null, requestId: `unit-${n}`, featureKey: "studio.image", provider: "x" });
    const r = await Promise.allSettled([1, 2, 3, 4].map(use));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(2);
    await expect(use(r.findIndex((x) => x.status === "fulfilled") + 1)).rejects.toMatchObject({ code: "limit_reached" });
    await db.update(aiUsage).set({ operation: "text", reservedUnits: IMAGE_RESERVE_UNITS * 2 }).where(eq(aiUsage.tenantId, ctx.tenantId));
    await expect(use(9)).rejects.toMatchObject({ code: "limit_reached" });
  });

  it("work paid with the merchant's own key stays out of the platform unit cap; platform-paid work does not", async () => {
    const { ctx, store } = await setup("ownkey");
    await setAiLimits(db, ctx, { monthlyUnitCap: 100, alertThresholdPct: 80 });
    await stubGemini();
    const media = await uploadMedia(db, ctx, store.id, await photo());
    forTenant(ctx.tenantId, imageKey);
    const direction = (await getStudioOptions(db, ctx, store.id)).ai.directions[0]!.key;
    const start = (key: string) => startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: key, mode: "ai", directions: [direction] });
    expect((await runStudioJob(db, ctx, store.id, (await start("own-key-0001")).id)).status).toBe("completed");
    const [row] = await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId));
    expect(row).toMatchObject({ status: "succeeded", outputUnits: 1290, metadata: { images: 1, billing: "merchant_key" } });

    forTenant(ctx.tenantId, { ...imageKey, source: "platform" } as TenantAiResolution);
    await expect(start("own-key-0002")).rejects.toMatchObject({ code: "limit_reached", message: expect.stringContaining("too small for one AI image") });
  });

  it("counts a billed answer that held no picture, and marks a timeout as possibly billed", async () => {
    const { ctx, store } = await setup("billed");
    forTenant(ctx.tenantId, imageKey);
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const direction = (await getStudioOptions(db, ctx, store.id)).ai.directions[0]!.key;
    const run = async (key: string) => runNextStudioItem(db, ctx, store.id, (await startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: key, mode: "ai", directions: [direction] })).id);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ candidates: [{ finishReason: "SAFETY" }], usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 7 } })));
    expect((await run("billed-0001")).status).toBe("failed");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 504 })));
    await run("billed-0002");
    const rows = await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId));
    expect(rows.find((r) => r.errorCategory === "policy")).toMatchObject({ status: "succeeded", inputUnits: 300, outputUnits: 7 });
    expect(rows.find((r) => r.errorCategory === "timeout")).toMatchObject({ status: "failed", metadata: { billable_unknown: true } });
  });

  it("the same key must mean the same styles, and an unknown style is refused", async () => {
    const { ctx, store } = await setup("styles", true);
    forTenant(ctx.tenantId, imageKey);
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const all = (await getStudioOptions(db, ctx, store.id)).ai.directions.map((d) => d.key);
    const start = (key: string, directions?: string[]) => startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: key, mode: "ai", directions });
    const first = await start("styles-0001", [all[0]!]);
    expect((await start("styles-0001", [all[0]!])).id).toBe(first.id);
    await expect(start("styles-0001")).rejects.toMatchObject({ code: "conflict" });
    const every = await start("styles-0002");
    expect((await start("styles-0002")).id).toBe(every.id);
    await expect(start("styles-0003", [all[0]!, "no_such_style"])).rejects.toMatchObject({ code: "validation" });
  });

  it("a worker that lost its claim cannot overwrite the result of the one that took over", async () => {
    const { ctx, store } = await setup("latework");
    forTenant(ctx.tenantId, imageKey);
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const direction = (await getStudioOptions(db, ctx, store.id)).ai.directions[0]!.key;
    const job = await startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "late-work-1", mode: "ai", directions: [direction] });
    vi.stubGlobal("fetch", vi.fn(async () => {
      // Meanwhile the lease ran out and another worker claimed the item.
      await db.update(studioJobItems).set({ leaseUntil: new Date(Date.now() + 500_000), attempts: 2 }).where(eq(studioJobItems.jobId, job.id));
      return new Response("{}", { status: 400 });
    }));
    await runNextStudioItem(db, ctx, store.id, job.id);
    const [item] = await db.select().from(studioJobItems).where(eq(studioJobItems.jobId, job.id));
    expect(item).toMatchObject({ status: "in_progress", attempts: 2 });
  });

  it("a draft cannot pick a photo that was removed", async () => {
    const { ctx, store } = await setup("gonephoto");
    const media = await uploadMedia(db, ctx, store.id, await photo());
    const draft = await createStudioDraft(db, ctx, store.id);
    await deleteMedia(db, ctx, store.id, media.id);
    await expect(saveStudioDraft(db, ctx, store.id, draft.id, { sourceAssetId: media.id, name: "X" })).rejects.toMatchObject({ code: "validation" });
  });

  it("finishing one product draft keeps the photos another open draft works with", async () => {
    const { ctx, store } = await setup("shareddraft");
    const media = await uploadMedia(db, ctx, store.id, await photo());
    await runStudioJob(db, ctx, store.id, (await startStudioJob(db, ctx, store.id, { sourceAssetId: media.id, idempotencyKey: "shared-draft-1", mode: "local" })).id);
    const one = await createStudioDraft(db, ctx, store.id);
    const two = await createStudioDraft(db, ctx, store.id);
    for (const d of [one, two]) await saveStudioDraft(db, ctx, store.id, d.id, { sourceAssetId: media.id, name: "Shared Kurta", title: "Shared Kurta", price: "499" });
    const before = (await db.select().from(mediaAssets).where(eq(mediaAssets.storeId, store.id))).length;
    await completeStudioDraft(db, ctx, store.id, one.id);
    expect(await db.select().from(mediaAssets).where(eq(mediaAssets.storeId, store.id))).toHaveLength(before);
    await discardStudioDraft(db, ctx, store.id, two.id);
    expect((await db.select().from(mediaAssets).where(eq(mediaAssets.storeId, store.id))).length).toBeLessThan(before);
  });

  it("saves a size guide from the merchant's numbers and shows it on the product", async () => {
    const { ctx, store } = await setup("size", true);
    const { p } = await productWithPhoto(ctx, store, "Sized Kurta");
    const r = await saveSizeGuide(db, ctx, store.id, p.id, { unit: "cm", measures: ["Chest", "Length"], rows: [{ size: "M", values: ["96", "70"] }, { size: "L", values: ["100", ""] }] });
    expect(r.missing).toEqual(["L Length"]);
    expect((await getPublicProduct(db, store, p.slug))!.extras!.sizeGuide).toMatchObject({ unit: "cm", rows: [{ size: "M", values: ["96", "70"] }, { size: "L", values: ["100", ""] }] });
    await saveSizeGuide(db, ctx, store.id, p.id, null);
    expect((await getPublicProduct(db, store, p.slug))!.extras?.sizeGuide ?? null).toBeNull();
  });
});

describe("blank product drafts do not pile up", () => {
  it("reuses this person's old or limit-blocking blank draft, never one with content or one just taken by another tab", async () => {
    const { ctx, store } = await setup("blank");
    const a = await createStudioDraft(db, ctx, store.id);
    const b = await createStudioDraft(db, ctx, store.id);
    expect(b.id).not.toBe(a.id); // fresh: another tab may be using it
    await db.update(productStudioDrafts).set({ updatedAt: new Date(Date.now() - 3_600_000) }).where(eq(productStudioDrafts.id, a.id));
    expect((await createStudioDraft(db, ctx, store.id)).id).toBe(a.id);
    expect((await createStudioDraft(db, ctx, store.id)).id).not.toBe(a.id); // a second tab right after
    await saveStudioDraft(db, ctx, store.id, a.id, { name: "Kurta" });
    await db.update(productStudioDrafts).set({ updatedAt: new Date(Date.now() - 3_600_000) }).where(eq(productStudioDrafts.id, a.id));
    expect((await createStudioDraft(db, ctx, store.id)).id).not.toBe(a.id);
    for (let i = 0; i < 25; i++) await createStudioDraft(db, ctx, store.id); // blank ones are recycled at the limit
    const open = await db.select().from(productStudioDrafts).where(and(eq(productStudioDrafts.storeId, store.id), eq(productStudioDrafts.status, "open")));
    expect(open.length).toBeLessThanOrEqual(20);
    for (const d of open) await saveStudioDraft(db, ctx, store.id, d.id, { name: `P ${d.id.slice(0, 4)}` });
    while ((await listOpenStudioDrafts(db, ctx, store.id)).length < 20) await saveStudioDraft(db, ctx, store.id, (await createStudioDraft(db, ctx, store.id)).id, { name: "Full" });
    await expect(createStudioDraft(db, ctx, store.id)).rejects.toMatchObject({ code: "limit_reached" });
  });
});
