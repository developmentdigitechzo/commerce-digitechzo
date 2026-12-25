import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { aiUsage, memberships, orders, stores, tenantLimits, usageCounters, type Role } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { adjustStock, archiveProduct, createProduct, createVariant } from "@/server/modules/catalogue";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { advanceOrderStatus, cancelOrder, markCashCollected, placeOrder } from "@/server/modules/orders";
import { connectCustomStore } from "@/server/modules/integrations";
import { ingestEvent } from "@/server/modules/events";
import { getStoreDashboard, getTenantOverview } from "@/server/modules/dashboard";
import { getTenantUsage } from "@/server/modules/usage-limits";
import { eventBody, freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
let n = 0;
const address = { line1: "1 Test Street", city: "Pune", state: "MH", postalCode: "411001", country: "in" };

async function shop(opts: { currency?: string; country?: string; timezone?: string } = {}) {
  const ctx = await makeTenant(db, "dash");
  return shopFor(ctx, opts);
}
async function shopFor(ctx: Awaited<ReturnType<typeof makeTenant>>, opts: { currency?: string; country?: string; timezone?: string } = {}) {
  const store = await createNativeStore(db, ctx, {
    name: `Shop ${++n}`,
    country: opts.country ?? "IN",
    currency: opts.currency ?? "INR",
    timezone: opts.timezone ?? "Asia/Kolkata",
  });
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true });
  return { ctx, store };
}
async function product(s: { ctx: Awaited<ReturnType<typeof makeTenant>>; store: { id: string } }, name: string, price: number, stock: number) {
  const p = await createProduct(db, s.ctx, s.store.id, { name, basePriceMinor: price, status: "active" });
  const { variant } = await createVariant(db, s.ctx, s.store.id, p.id, { sku: `D-${++n}`, title: "Default", initialStock: stock });
  return { p, variant };
}
async function buy(storeId: string, variantId: string, qty: number, placedAt?: Date) {
  const r = await placeOrder(db, {
    storeId,
    idempotencyKey: `k-${++n}-${Math.random().toString(36).slice(2)}`,
    lines: [{ variantId, quantity: qty }],
    customer: { name: "Asha Buyer", email: `b${++n}@example.test`, marketingConsent: false },
    shippingAddress: address,
    paymentMethod: "cod",
  });
  if (placedAt) await db.update(orders).set({ placedAt }).where(eq(orders.id, r.order.id));
  return r.order;
}

const NOW = new Date("2026-06-15T10:00:00Z"); // 15:30 in Kolkata, 15 June local

describe("store dashboard: aggregates match seeded orders exactly", () => {
  it("counts, order value, paid and average per period; cancelled excluded; time zone buckets", async () => {
    const s = await shop();
    const { variant } = await product(s, "Scarf", 10000, 100);
    // Today (Kolkata): 2 orders. 00:10 IST on 15 June is 18:40 UTC on the 14th: today locally, "yesterday" in UTC.
    const early = await buy(s.store.id, variant.id, 1, new Date("2026-06-14T18:40:00Z"));
    const midday = await buy(s.store.id, variant.id, 2, new Date("2026-06-15T05:00:00Z"));
    // 23:50 IST on 14 June (18:20 UTC): yesterday locally.
    await buy(s.store.id, variant.id, 1, new Date("2026-06-14T18:20:00Z"));
    // 10 days ago, 40 days ago (outside 30d), and a cancelled one today.
    await buy(s.store.id, variant.id, 3, new Date("2026-06-05T08:00:00Z"));
    await buy(s.store.id, variant.id, 1, new Date("2026-05-01T08:00:00Z"));
    const cancelled = await buy(s.store.id, variant.id, 5, new Date("2026-06-15T06:00:00Z"));
    await cancelOrder(db, s.ctx, s.store.id, cancelled.id, { reason: "test" });
    for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, midday.id, to);
    await markCashCollected(db, s.ctx, s.store.id, midday.id);

    const d = await getStoreDashboard(db, s.ctx, s.store.id, { range: 30, now: NOW });
    const b = d.orderBuckets!;
    expect(b.today.orders).toBe(2);
    expect(b.today.byCurrency).toEqual([{ currency: "INR", orders: 2, valueMinor: early.totalMinor + midday.totalMinor, paidMinor: midday.totalMinor, averageOrderMinor: Math.round((early.totalMinor + midday.totalMinor) / 2) }]);
    expect(b.d7.orders).toBe(3);
    expect(b.d30.orders).toBe(4);
    expect(b.range.orders).toBe(4);
    expect(b.daily).toHaveLength(30);
    expect(b.daily.reduce((x, y) => x + y.orders, 0)).toBe(4);
    expect(b.daily.at(-1)).toEqual({ day: "2026-06-15", orders: 2 });
    // Status breakdown covers the range and includes the cancelled order.
    const by = Object.fromEntries(d.statusCounts.map((x) => [x.status, x.count]));
    expect(by).toEqual({ placed: 3, shipped: 1, cancelled: 1 });
    expect(d.hasAnyOrders).toBe(true);
    // Open payments: 3 COD still to collect in the store (placed, not cancelled, not paid): early, yesterday, 10d, 40d = 4
    expect(d.openPayments!.payOnDelivery).toBe(4);
    // Work still open counts whatever its date: the 40-day-old order is outside the range but not finished.
    expect(d.openOrders).toEqual({ placed: 4, confirmed: 0, packed: 0 });
    expect(d.openPayments!.outstandingByCurrency).toHaveLength(1);
  });

  it("best sellers sum order lines in the range, cancelled orders excluded, bounded and ordered", async () => {
    const s = await shop();
    const a = await product(s, "Alpha", 1000, 100);
    const bProd = await product(s, "Beta", 2000, 100);
    const c = await product(s, "Gamma", 3000, 100);
    await buy(s.store.id, a.variant.id, 2, new Date("2026-06-15T05:00:00Z"));
    await buy(s.store.id, a.variant.id, 1, new Date("2026-06-14T05:00:00Z"));
    await buy(s.store.id, bProd.variant.id, 5, new Date("2026-06-13T05:00:00Z"));
    const x = await buy(s.store.id, c.variant.id, 8, new Date("2026-06-13T05:00:00Z"));
    await cancelOrder(db, s.ctx, s.store.id, x.id);
    await buy(s.store.id, c.variant.id, 9, new Date("2026-03-01T05:00:00Z")); // outside 7d
    const d = await getStoreDashboard(db, s.ctx, s.store.id, { range: 7, now: NOW });
    expect(d.topProducts!.map((t) => [t.name, t.units])).toEqual([["Beta", 5], ["Alpha", 3]]);
  });

  it("low and out of stock come from the stock ledger levels; archived and untracked are skipped", async () => {
    const s = await shop();
    const ok = await product(s, "Plenty", 1000, 50);
    const low = await product(s, "Few", 1000, 3);
    const out = await product(s, "None", 1000, 0);
    const gone = await product(s, "Retired", 1000, 0);
    await archiveProduct(db, s.ctx, s.store.id, gone.p.id);
    const d = await getStoreDashboard(db, s.ctx, s.store.id, { now: NOW });
    expect(d.stock!.out).toBe(1);
    expect(d.stock!.low).toBe(1);
    expect(d.stock!.items.map((i) => [i.productName, i.onHand, i.level])).toEqual([["None", 0, "out"], ["Few", 3, "low"]]);
    // Selling the last units moves it into "out" with no other action.
    await adjustStock(db, s.ctx, s.store.id, low.variant.id, { delta: -3, reason: "correction" });
    const d2 = await getStoreDashboard(db, s.ctx, s.store.id, { now: NOW });
    expect(d2.stock).toMatchObject({ out: 2, low: 0 });
    expect(ok.variant.id).toBeTruthy();
  });

  it("an empty store is empty, not zero-padded fiction: no orders, no stock rows, checklist from state", async () => {
    const s = await shop();
    const d = await getStoreDashboard(db, s.ctx, s.store.id, { now: NOW });
    expect(d.hasAnyOrders).toBe(false);
    expect(d.recentOrders).toEqual([]);
    expect(d.topProducts).toEqual([]);
    expect(d.stock).toMatchObject({ out: 0, low: 0, items: [] });
    expect(d.checklist!.done).toBeLessThan(d.checklist!.total);
    expect(d.checklist!.items.find((i) => i.key === "payments")!.state).toBe("complete");
    expect(d.checklist!.items.find((i) => i.key === "policies")!.state).toBe("not_started");
  });

  it("orders in different currencies stay separate in one tenant overview", async () => {
    const ctx = await makeTenant(db, "multi");
    const inr = await shopFor(ctx, { currency: "INR" });
    const usd = await shopFor(ctx, { currency: "USD", country: "US", timezone: "America/New_York" });
    const p1 = await product(inr, "Rupee thing", 10000, 10);
    const p2 = await product(usd, "Dollar thing", 2500, 10);
    await buy(inr.store.id, p1.variant.id, 1, new Date("2026-06-15T05:00:00Z"));
    await buy(usd.store.id, p2.variant.id, 2, new Date("2026-06-15T05:00:00Z"));
    const o = await getTenantOverview(db, ctx, { range: 7, now: NOW });
    expect(o.rangeOrders).toBe(2);
    expect(o.rangeByCurrency!.map((c) => [c.currency, c.orders])).toEqual([["INR", 1], ["USD", 1]]);
    const usdTotal = o.rangeByCurrency!.find((c) => c.currency === "USD")!;
    expect(usdTotal.valueMinor).toBeGreaterThanOrEqual(5000);
    expect(usdTotal.valueMinor).toBeLessThan(10000);
  });

  it("recent orders are limited and newest first", async () => {
    const s = await shop();
    const { variant } = await product(s, "Many", 1000, 500);
    for (let i = 0; i < 10; i += 1) await buy(s.store.id, variant.id, 1, new Date(Date.UTC(2026, 5, 1 + i, 5)));
    const d = await getStoreDashboard(db, s.ctx, s.store.id, { now: NOW });
    expect(d.recentOrders).toHaveLength(8);
    expect(d.recentOrders[0]!.placedAt.getTime()).toBeGreaterThan(d.recentOrders[7]!.placedAt.getTime());
  });
});

describe("permissions", () => {
  it("staff get operational numbers but no amounts or best sellers; analyst gets all", async () => {
    const s = await shop();
    const { variant } = await product(s, "Perm", 10000, 10);
    await buy(s.store.id, variant.id, 1, new Date("2026-06-15T05:00:00Z"));
    const staff = await getStoreDashboard(db, asRole(s.ctx, "staff"), s.store.id, { now: NOW });
    expect(staff.financial).toBe(false);
    expect(staff.orderBuckets!.today.orders).toBe(1);
    expect(staff.orderBuckets!.today.byCurrency).toBeNull();
    expect(staff.topProducts).toBeNull();
    expect(staff.openPayments!.outstandingByCurrency).toBeNull();
    expect(staff.recentOrders[0]!.totalMinor).toBeNull();
    const analyst = await getStoreDashboard(db, asRole(s.ctx, "analyst"), s.store.id, { now: NOW });
    expect(analyst.financial).toBe(true);
    expect(analyst.orderBuckets!.today.byCurrency).toHaveLength(1);
  });

  it("usage is refused for staff", async () => {
    const s = await shop();
    await expect(getTenantUsage(db, asRole(s.ctx, "staff"), { now: NOW })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("tenant isolation", () => {
  it("another tenant's store looks missing; their orders, stock, events and usage never appear", async () => {
    const a = await shop();
    const b = await shop();
    const pa = await product(a, "A-only", 1000, 2);
    const pb = await product(b, "B-only", 1000, 2);
    await buy(a.store.id, pa.variant.id, 1, new Date("2026-06-15T05:00:00Z"));
    await buy(b.store.id, pb.variant.id, 1, new Date("2026-06-15T05:00:00Z"));
    await expect(getStoreDashboard(db, a.ctx, b.store.id, { now: NOW })).rejects.toMatchObject({ code: "not_found" });
    const da = await getStoreDashboard(db, a.ctx, a.store.id, { now: NOW });
    expect(JSON.stringify(da)).not.toContain("B-only");
    expect(da.stock!.items.every((i) => i.productName === "A-only")).toBe(true);
    expect(da.recentOrders).toHaveLength(1);
    const oa = await getTenantOverview(db, a.ctx, { now: NOW, range: 30 });
    expect(oa.stores.map((x) => x.store.id)).toEqual([a.store.id]);
    expect(oa.rangeOrders).toBe(1);
    const ua = await getTenantUsage(db, a.ctx, { now: NOW });
    expect(ua.rows.find((r) => r.key === "products")!.value).toBe(1);
    // Limits are tenant scoped.
    await db.insert(tenantLimits).values({ tenantId: b.ctx.tenantId, limitKey: "products", limitValue: 1 });
    const ua2 = await getTenantUsage(db, a.ctx, { now: NOW });
    expect(ua2.rows.find((r) => r.key === "products")!.limit).toBeNull();
  });
});

describe("connected store: event intake health", () => {
  it("shows last event and counts by type from real events only; no orders are claimed", async () => {
    const ctx = await makeTenant(db, "conn");
    const c = await connectCustomStore(db, ctx, { name: "Site", websiteUrl: "https://shop.example.test" });
    const empty = await getStoreDashboard(db, ctx, c.store.id, { now: new Date() });
    expect(empty.ordersAvailable).toBe(false);
    expect(empty.eventHealth!.lastEventAt).toBeNull();
    expect(empty.eventHealth!.totalInWindow).toBe(0);
    expect(empty.checklist!.items.find((i) => i.key === "first_event")!.state).toBe("not_started");
    for (const name of ["order_created", "order_created", "add_to_cart"]) {
      const res = await ingestEvent(db, { authorization: `Bearer ${c.secret}`, rawBody: eventBody({ event_name: name }) });
      expect(res.ok).toBe(true);
    }
    const d = await getStoreDashboard(db, ctx, c.store.id, { now: new Date(Date.now() + 1000) });
    expect(d.eventHealth!.totalInWindow).toBe(3);
    expect(d.eventHealth!.byType).toEqual([{ name: "order_created", count: 2 }, { name: "add_to_cart", count: 1 }]);
    expect(d.eventHealth!.byStatus).toEqual([{ status: "received", count: 3 }]);
    expect(d.eventHealth!.lastEventAt).not.toBeNull();
    expect(d.checklist!.items.find((i) => i.key === "first_event")!.state).toBe("complete");
    expect(d.orderBuckets).toBeNull();
  });
});

describe("usage screen read model", () => {
  it("measures real counts, shows 'no limit' without a configured row and never invents a cap", async () => {
    const s = await shop();
    const p = await product(s, "U1", 1000, 5);
    await product(s, "U2", 1000, 5);
    await buy(s.store.id, p.variant.id, 1);
    const u = await getTenantUsage(db, s.ctx);
    const row = (k: string) => u.rows.find((r) => r.key === k)!;
    expect(row("products")).toMatchObject({ value: 2, limit: null, state: "no_limit" });
    expect(row("stores")).toMatchObject({ value: 1, limit: null });
    expect(row("staff_accounts")).toMatchObject({ value: 1 });
    expect(row("orders_monthly").value).toBe(1);
    expect(row("storage")).toMatchObject({ value: 0, limit: null }); // measured from the media library (no photos yet)
    expect(u.warnings).toEqual([]);
    expect(u.ai.monthlyCap).toBeNull();
  });

  it("warns at the configured percentage and at the limit, and counts only active staff", async () => {
    const s = await shop();
    await product(s, "W1", 1000, 1);
    await product(s, "W2", 1000, 1);
    await product(s, "W3", 1000, 1);
    await db.insert(tenantLimits).values([
      { tenantId: s.ctx.tenantId, limitKey: "products", limitValue: 4, warnPct: 70 },
      { tenantId: s.ctx.tenantId, limitKey: "stores", limitValue: 1 },
    ]);
    const u = await getTenantUsage(db, s.ctx);
    expect(u.rows.find((r) => r.key === "products")).toMatchObject({ value: 3, limit: 4, state: "warning", usedPct: 75 });
    expect(u.rows.find((r) => r.key === "stores")).toMatchObject({ state: "reached" });
    expect(u.warnings.map((w) => w.label).sort()).toEqual(["Products", "Stores"]);
    const m = await db.select().from(memberships).where(eq(memberships.tenantId, s.ctx.tenantId));
    expect(m).toHaveLength(1);
    // A warning never blocks the store: orders and products can still be created at the limit.
    await product(s, "W4", 1000, 1);
    await product(s, "W5", 1000, 1);
    const u2 = await getTenantUsage(db, s.ctx);
    expect(u2.rows.find((r) => r.key === "products")).toMatchObject({ value: 5, state: "reached" });
  });

  it("rejects an unknown limit key at the database", async () => {
    const s = await shop();
    await expect(db.insert(tenantLimits).values({ tenantId: s.ctx.tenantId, limitKey: "bogus", limitValue: 1 })).rejects.toThrow();
  });

  it("reads exact intake counters for the month and AI units/estimates for the tenant only", async () => {
    const a = await shop();
    const b = await shop();
    await db.insert(usageCounters).values([
      { tenantId: a.ctx.tenantId, storeId: a.store.id, metric: "events_received", period: "2026-06-03", quantity: 7, accuracy: "exact", source: "event intake" },
      { tenantId: a.ctx.tenantId, storeId: a.store.id, metric: "events_received", period: "2026-05-30", quantity: 100, accuracy: "exact", source: "event intake" },
      { tenantId: b.ctx.tenantId, storeId: b.store.id, metric: "events_received", period: "2026-06-03", quantity: 999, accuracy: "exact", source: "event intake" },
    ]);
    await db.insert(aiUsage).values([
      { tenantId: a.ctx.tenantId, requestId: "r1", featureKey: "f", taskType: "t", status: "succeeded", inputUnits: 100, outputUnits: 50, costEstimateMicros: 3000, currency: "USD", traceId: "t1", requestedAt: new Date("2026-06-10T00:00:00Z") },
      { tenantId: a.ctx.tenantId, requestId: "r2", featureKey: "f", taskType: "t", status: "failed", inputUnits: 999, outputUnits: 0, traceId: "t2", requestedAt: new Date("2026-06-10T00:00:00Z") },
      { tenantId: b.ctx.tenantId, requestId: "r3", featureKey: "f", taskType: "t", status: "succeeded", inputUnits: 5000, outputUnits: 0, traceId: "t3", requestedAt: new Date("2026-06-10T00:00:00Z") },
    ]);
    const u = await getTenantUsage(db, a.ctx, { now: NOW });
    expect(u.rows.find((r) => r.key === "events_monthly")!.value).toBe(7);
    expect(u.ai).toMatchObject({ unitsThisMonth: 150, requestsThisMonth: 1, estimatedCost: [{ currency: "USD", micros: 3000 }] });
  });
});
