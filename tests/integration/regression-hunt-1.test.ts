import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { tenants } from "@/server/db/schema";
import { createNativeStore, getPublicStoreBySlug } from "@/server/modules/stores";
import { createProduct, createVariant } from "@/server/modules/catalogue";
import { getPublicPage, getPublicProduct, listPublicProducts } from "@/server/modules/storefront";
import { updateStorePage } from "@/server/modules/storefront-admin";
import { storePages } from "@/server/db/schema";
import { and } from "drizzle-orm";
import { getUsageOverview, recordUsage } from "@/server/modules/usage";
import { getPricingView, upsertPlatformPrice } from "@/server/modules/pricing";
import { resolveVisitorCurrency } from "@/lib/locale/currency";
import { firstParagraph } from "@/lib/page-body";
import { monogram } from "@/components/storefront/parts";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
const profile = { name: "Hunt Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
const NUL = "a\u0000b";
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("bug hunt regressions: storefront input", () => {
  it("NUL bytes in public input never reach the database as errors", async () => {
    const ctx = await makeTenant(db, "nul");
    const store = await createNativeStore(db, ctx, profile);
    await expect(listPublicProducts(db, store, { q: NUL })).resolves.toBeTruthy();
    await expect(listPublicProducts(db, store, { category: NUL })).resolves.toBeTruthy();
    await expect(getPublicProduct(db, store, NUL)).resolves.toBeNull();
    await expect(getPublicPage(db, store, NUL)).resolves.toBeNull();
  });

  it("a suspended merchant's store is not public", async () => {
    const ctx = await makeTenant(db, "susp");
    const store = await createNativeStore(db, ctx, profile);
    expect(await getPublicStoreBySlug(db, store.slug!)).not.toBeNull();
    await db.update(tenants).set({ status: "suspended" }).where(eq(tenants.id, ctx.tenantId));
    expect(await getPublicStoreBySlug(db, store.slug!)).toBeNull();
  });

  it("template marker is case-insensitive and an empty page cannot be published", async () => {
    const ctx = await makeTenant(db, "tpl");
    const store = await createNativeStore(db, ctx, profile);
    const [page] = await db.select().from(storePages).where(and(eq(storePages.storeId, store.id), eq(storePages.slug, "about")));
    const pageId = page!.id;
    await expect(updateStorePage(db, ctx, store.id, pageId, { title: "About", body: "[Template] placeholder legal text", published: true })).rejects.toThrow();
    await expect(updateStorePage(db, ctx, store.id, pageId, { title: "About", body: "   ", published: true })).rejects.toThrow();
    await expect(updateStorePage(db, ctx, store.id, pageId, { title: "About", body: "We sell scarves.", published: true })).resolves.toBeTruthy();
  });
});

describe("bug hunt regressions: text helpers", () => {
  it("never produce lone surrogates", () => {
    expect(LONE_SURROGATE.test(monogram("😀 Shop"))).toBe(false);
    expect(LONE_SURROGATE.test(firstParagraph("😀".repeat(300), 160))).toBe(false);
  });
});

describe("bug hunt regressions: usage honesty", () => {
  it("NaN days does not throw; never-recorded metrics are 'not measured', not zero", async () => {
    const ctx = await makeTenant(db, "use");
    const store = await createNativeStore(db, ctx, profile);
    const u = await getUsageOverview(db, ctx, store.id, { days: Number.NaN });
    const job = u.lines.find((l) => l.metric === "job_runtime_ms")!;
    expect(job).toMatchObject({ measured: false, quantity: null, accuracy: null });
    // Platform-counted metrics are exact: nothing happened means zero.
    expect(u.lines.find((l) => l.metric === "events_received")).toMatchObject({ measured: true, quantity: 0 });
    await recordUsage(db, { tenantId: ctx.tenantId, storeId: store.id, metric: "job_runtime_ms", quantity: 5, source: "worker", accuracy: "exact", idempotencyKey: "k-1", windowStart: new Date(), windowEnd: new Date() });
    const again = await getUsageOverview(db, ctx, store.id);
    expect(again.lines.find((l) => l.metric === "job_runtime_ms")).toMatchObject({ measured: true, quantity: 5 });
  });
});

describe("bug hunt regressions: currency and pricing", () => {
  const get = (h: Record<string, string>) => ({ get: (n: string) => h[n] ?? null });
  it("honours q-weights, script subtags and underscore tags", () => {
    expect(resolveVisitorCurrency(get({ "accept-language": "de-DE;q=0.1,en-IN;q=0.9" })).currency).toBe("INR");
    expect(resolveVisitorCurrency(get({ "accept-language": "ms-Latn-MY" })).currency).toBe("MYR");
    expect(resolveVisitorCurrency(get({ "accept-language": "en_IN" })).currency).toBe("INR");
    expect(resolveVisitorCurrency(get({ "accept-language": "xx-ZZ,en-GB;q=0.5" })).currency).toBe("GBP");
  });

  it("tells the visitor which plans are not priced in their currency yet", async () => {
    const d = await freshDb();
    const past = new Date("2026-01-01T00:00:00Z");
    const ap = { status: "approved" as const, effectiveFrom: past, approvedBy: "founder", billingPeriod: "month" as const };
    await upsertPlatformPrice(d, { ...ap, planKey: "hstarter", planName: "Starter", currency: "INR", amountMinor: 100 });
    await upsertPlatformPrice(d, { ...ap, planKey: "hstarter", planName: "Starter", currency: "USD", amountMinor: 100 });
    await upsertPlatformPrice(d, { ...ap, planKey: "hgrowth", planName: "Growth", currency: "USD", amountMinor: 300 });
    const v = await getPricingView(d, "INR", { now: new Date("2030-01-01") });
    expect(v.usedFallback).toBe(false);
    expect(v.missingPlans).toEqual(["Growth"]);
  });
});
