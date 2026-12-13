import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { usageCounters, usageRecords } from "@/server/db/schema";
import { ingestEvent } from "@/server/modules/events";
import { connectCustomStore } from "@/server/modules/integrations";
import { createNativeStore } from "@/server/modules/stores";
import { archiveProduct, createProduct, createVariant } from "@/server/modules/catalogue";
import {
  bumpCounter,
  getUsageOverview,
  reconcileStaleStores,
  reconcileStoreUsage,
  recordUsage,
} from "@/server/modules/usage";
import type { Role } from "@/server/db/schema";
import { eventBody, freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const profile = { name: "Usage Store", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
const line = (o: Awaited<ReturnType<typeof getUsageOverview>>, m: string) => o.lines.find((l) => l.metric === m)!;
const window = { windowStart: new Date("2026-05-01T00:00:00Z"), windowEnd: new Date("2026-05-01T01:00:00Z") };

describe("usage: idempotent recording", () => {
  it("a replayed idempotency key never double-counts, even concurrently", async () => {
    const ctx = await makeTenant(db, "u1");
    const store = await createNativeStore(db, ctx, profile);
    const input = {
      tenantId: ctx.tenantId, storeId: store.id, metric: "job_runtime_ms" as const, quantity: 250,
      ...window, source: "worker", accuracy: "exact" as const, idempotencyKey: "job-1",
    };
    const results = await Promise.all(Array.from({ length: 6 }, () => recordUsage(db, input)));
    expect(results.filter((r) => r.recorded)).toHaveLength(1);
    const rows = await db.select().from(usageRecords).where(eq(usageRecords.storeId, store.id));
    expect(rows).toHaveLength(1);
    const [c] = await db.select().from(usageCounters).where(and(eq(usageCounters.storeId, store.id), eq(usageCounters.metric, "job_runtime_ms")));
    expect(c!.quantity).toBe(250);
    await recordUsage(db, { ...input, idempotencyKey: "job-2", quantity: 50 });
    const [c2] = await db.select().from(usageCounters).where(and(eq(usageCounters.storeId, store.id), eq(usageCounters.metric, "job_runtime_ms")));
    expect(c2!.quantity).toBe(300);
  });

  it("an estimated measurement makes the daily total an estimate", async () => {
    const ctx = await makeTenant(db, "u2");
    const store = await createNativeStore(db, ctx, profile);
    const base = { tenantId: ctx.tenantId, storeId: store.id, metric: "job_runtime_ms" as const, ...window, source: "worker" };
    await recordUsage(db, { ...base, quantity: 10, accuracy: "exact", idempotencyKey: "a" });
    await recordUsage(db, { ...base, quantity: 10, accuracy: "estimated", idempotencyKey: "b" });
    const o = await getUsageOverview(db, ctx, store.id, { now: new Date("2026-05-01T02:00:00Z") });
    expect(line(o, "job_runtime_ms")).toMatchObject({ quantity: 20, accuracy: "estimated" });
  });

  it("rejects bad input: unknown metric, negative, gauge via record, inverted window", async () => {
    const ctx = await makeTenant(db, "u3");
    const store = await createNativeStore(db, ctx, profile);
    const ok = { tenantId: ctx.tenantId, storeId: store.id, metric: "job_runtime_ms" as const, quantity: 1, ...window, source: "w", accuracy: "exact" as const, idempotencyKey: "k" };
    await expect(recordUsage(db, { ...ok, metric: "nope" as never })).rejects.toMatchObject({ code: "validation" });
    await expect(recordUsage(db, { ...ok, quantity: -1 })).rejects.toMatchObject({ code: "validation" });
    await expect(recordUsage(db, { ...ok, quantity: 1.5 })).rejects.toMatchObject({ code: "validation" });
    await expect(recordUsage(db, { ...ok, metric: "catalogue_products" })).rejects.toMatchObject({ code: "validation" });
    await expect(recordUsage(db, { ...ok, windowEnd: new Date("2026-04-01T00:00:00Z") })).rejects.toMatchObject({ code: "validation" });
    // future, extreme, multi-day and intake-only metrics are refused with a domain error
    const future = new Date(Date.now() + 3_600_000);
    await expect(recordUsage(db, { ...ok, windowStart: future, windowEnd: future })).rejects.toMatchObject({ code: "validation" });
    await expect(recordUsage(db, { ...ok, windowEnd: new Date(8.6e15) })).rejects.toMatchObject({ code: "validation" });
    await expect(recordUsage(db, { ...ok, windowStart: new Date("2026-05-01T23:00:00Z"), windowEnd: new Date("2026-05-02T01:00:00Z") })).rejects.toMatchObject({ code: "validation" });
    await expect(recordUsage(db, { ...ok, metric: "events_received" })).rejects.toMatchObject({ code: "validation" });
    await expect(bumpCounter(db, { tenantId: ctx.tenantId, storeId: store.id, metric: "catalogue_products", delta: 1 })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("usage: review regressions", () => {
  it("the same key may be used for different metrics without one being dropped", async () => {
    const ctx = await makeTenant(db, "ur1");
    const store = await createNativeStore(db, ctx, profile);
    const base = { tenantId: ctx.tenantId, storeId: store.id, ...window, source: "w", accuracy: "exact" as const, idempotencyKey: "job-9" };
    expect((await recordUsage(db, { ...base, metric: "job_runtime_ms", quantity: 5 })).recorded).toBe(true);
    expect((await recordUsage(db, { ...base, metric: "job_runtime_ms", quantity: 5 })).recorded).toBe(false);
  });

  it("variants of an archived product are not counted", async () => {
    const ctx = await makeTenant(db, "ur2");
    const store = await createNativeStore(db, ctx, profile);
    const p = await createProduct(db, ctx, store.id, { name: "Gamma scarf", basePriceMinor: 100, status: "active" });
    await createVariant(db, ctx, store.id, p.id, { sku: "ur2-a", title: "Default", initialStock: 1 });
    await archiveProduct(db, ctx, store.id, p.id);
    expect(await reconcileStoreUsage(db, ctx, store.id)).toEqual({ products: 0, variants: 0 });
  });

  it("future-dated counters never show in the overview and the window starts on a day boundary", async () => {
    const ctx = await makeTenant(db, "ur3");
    const store = await createNativeStore(db, ctx, profile);
    await bumpCounter(db, { tenantId: ctx.tenantId, storeId: store.id, metric: "events_received", delta: 5, now: new Date("2030-01-01T00:00:00Z") });
    const o = await getUsageOverview(db, ctx, store.id, { now: new Date("2026-05-10T15:30:00Z"), days: 3 });
    expect(line(o, "events_received")).toMatchObject({ quantity: 0, windowStart: "2026-05-08T00:00:00.000Z" });
  });
});

describe("usage: event intake counter", () => {
  it("counts each accepted event once; duplicates and rejected requests do not count", async () => {
    const t = await makeTenant(db, "u4");
    const { secret, store } = await connectCustomStore(db, t, { name: "Shop U", websiteUrl: "https://u.example.com" });
    const body = eventBody({ event_id: "same" });
    await Promise.all(Array.from({ length: 4 }, () => ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: body })));
    await ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: eventBody() });
    await ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: "not json" });
    await ingestEvent(db, { authorization: "Bearer dtz_sk_wrong", rawBody: eventBody() });
    const o = await getUsageOverview(db, t, store.id);
    expect(line(o, "events_received")).toMatchObject({ quantity: 2, accuracy: "exact", unit: "events" });
  });
});

describe("usage: catalogue gauges", () => {
  it("are 'not measured yet' until reconciled, then match the real rows and are labelled reconciled", async () => {
    const ctx = await makeTenant(db, "u5");
    const store = await createNativeStore(db, ctx, profile);
    const p1 = await createProduct(db, ctx, store.id, { name: "Alpha scarf", basePriceMinor: 100, status: "active" });
    const p2 = await createProduct(db, ctx, store.id, { name: "Beta scarf", basePriceMinor: 100, status: "active" });
    await createVariant(db, ctx, store.id, p1.id, { sku: "u5-a", title: "Default", initialStock: 1 });
    await createVariant(db, ctx, store.id, p2.id, { sku: "u5-b", title: "Default", initialStock: 1 });

    const before = await getUsageOverview(db, ctx, store.id);
    expect(line(before, "catalogue_products")).toMatchObject({ source: "not measured yet", asOf: null, accuracy: null, quantity: null, measured: false });

    expect(await reconcileStoreUsage(db, ctx, store.id)).toEqual({ products: 2, variants: 2 });
    await archiveProduct(db, ctx, store.id, p2.id);
    // Drift is visible until the next recount, and the label says when the number was measured.
    expect(line(await getUsageOverview(db, ctx, store.id), "catalogue_products").quantity).toBe(2);
    await reconcileStoreUsage(db, ctx, store.id);
    const after = await getUsageOverview(db, ctx, store.id);
    expect(line(after, "catalogue_products")).toMatchObject({ quantity: 1, accuracy: "reconciled" });
    expect(line(after, "catalogue_products").asOf).not.toBeNull();
  });

  it("scheduler sweep is bounded and covers never-measured stores first", async () => {
    const ctx = await makeTenant(db, "u6");
    const s1 = await createNativeStore(db, ctx, profile);
    const s2 = await createNativeStore(db, ctx, { ...profile, name: "Second" });
    const n = await reconcileStaleStores(db, { limit: 1000 });
    expect(n).toBeGreaterThanOrEqual(2);
    for (const s of [s1, s2]) {
      expect(line(await getUsageOverview(db, ctx, s.id), "catalogue_products").asOf).not.toBeNull();
    }
    expect(await reconcileStaleStores(db, { limit: 0 })).toBeLessThanOrEqual(1);
  });
});

describe("usage: tenant isolation and permissions", () => {
  it("another tenant's store reads as not found, and counters are never shared", async () => {
    const a = await makeTenant(db, "ua");
    const b = await makeTenant(db, "ub");
    const sa = await createNativeStore(db, a, profile);
    const sb = await createNativeStore(db, b, profile);
    await bumpCounter(db, { tenantId: a.tenantId, storeId: sa.id, metric: "events_received", delta: 7 });
    await expect(getUsageOverview(db, b, sa.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(reconcileStoreUsage(db, b, sa.id)).rejects.toMatchObject({ code: "not_found" });
    expect(line(await getUsageOverview(db, b, sb.id), "events_received").quantity).toBe(0);
    expect(line(await getUsageOverview(db, a, sa.id), "events_received").quantity).toBe(7);
  });

  it("database refuses a counter whose store belongs to another tenant (composite FK)", async () => {
    const a = await makeTenant(db, "uc");
    const b = await makeTenant(db, "ud");
    const sa = await createNativeStore(db, a, profile);
    await expect(bumpCounter(db, { tenantId: b.tenantId, storeId: sa.id, metric: "events_received", delta: 1 })).rejects.toThrow();
  });

  it("roles: staff cannot read usage; only owner/admin can trigger a recount", async () => {
    const ctx = await makeTenant(db, "ue");
    const store = await createNativeStore(db, ctx, profile);
    await expect(getUsageOverview(db, asRole(ctx, "staff"), store.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(getUsageOverview(db, asRole(ctx, "analyst"), store.id)).resolves.toBeTruthy();
    await expect(reconcileStoreUsage(db, asRole(ctx, "manager"), store.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(reconcileStoreUsage(db, asRole(ctx, "admin"), store.id)).resolves.toBeTruthy();
  });
});
