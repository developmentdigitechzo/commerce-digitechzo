import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, orders, stores, type Role } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { createProduct, createVariant } from "@/server/modules/catalogue";
import { createDiscount } from "@/server/modules/discounts";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { advanceOrderStatus, cancelOrder, markCashCollected, placeOrder, recordRefund } from "@/server/modules/orders";
import { connectCustomStore } from "@/server/modules/integrations";
import { REPORT_KEYS, exportStoreReportCsv, getStoreReport, reportToCsv } from "@/server/modules/reports";
import { can } from "@/server/tenancy/permissions";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
const NOW = new Date("2026-06-15T10:00:00Z");
let n = 0;
const address = { line1: "1 Test Street", city: "Pune", state: "MH", postalCode: "411001", country: "in" };
type Ctx = Awaited<ReturnType<typeof makeTenant>>;

async function shop(ctx?: Ctx, name = "Shop") {
  const c = ctx ?? (await makeTenant(db, "rep"));
  const store = await createNativeStore(db, c, { name: `${name} ${++n}`, country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, c, store.id, { codEnabled: true });
  return { ctx: c, store };
}
async function product(s: { ctx: Ctx; store: { id: string } }, name: string, price: number) {
  const p = await createProduct(db, s.ctx, s.store.id, { name, basePriceMinor: price, status: "active" });
  const { variant } = await createVariant(db, s.ctx, s.store.id, p.id, { sku: `R-${++n}`, title: "Default", initialStock: 500 });
  return variant;
}
async function buy(storeId: string, variantId: string, qty: number, o: { at?: Date; email?: string; coupon?: string } = {}) {
  const r = await placeOrder(db, {
    storeId,
    idempotencyKey: `k-${++n}-${Math.random().toString(36).slice(2)}`,
    lines: [{ variantId, quantity: qty }],
    customer: { name: "Asha Buyer", email: o.email ?? `b${++n}@example.test`, marketingConsent: false },
    shippingAddress: address,
    paymentMethod: "cod",
    couponCode: o.coupon,
  });
  if (o.at) await db.update(orders).set({ placedAt: o.at }).where(eq(orders.id, r.order.id));
  return r.order;
}
const R30 = { range: "30" };

describe("reports: numbers equal the saved orders", () => {
  it("sales by day, status, products, payments, coupons, refunds, customers on a seeded store", async () => {
    const s = await shop();
    const alpha = await product(s, "Alpha", 10000);
    const beta = await product(s, "Beta", 5000);
    await createDiscount(db, s.ctx, s.store.id, { code: "SAVE10", type: "percentage", value: 1000 });
    // Day 15 June (IST): two orders for the same buyer, one with a coupon. Day 14: one order. Day 13: cancelled.
    const o1 = await buy(s.store.id, alpha.id, 2, { at: new Date("2026-06-15T05:00:00Z"), email: "same@example.test", coupon: "SAVE10" });
    const o2 = await buy(s.store.id, beta.id, 1, { at: new Date("2026-06-15T06:00:00Z"), email: "same@example.test" });
    const o3 = await buy(s.store.id, alpha.id, 1, { at: new Date("2026-06-14T05:00:00Z"), email: "other@example.test" });
    const gone = await buy(s.store.id, alpha.id, 9, { at: new Date("2026-06-13T05:00:00Z") });
    await cancelOrder(db, s.ctx, s.store.id, gone.id);
    // Old order outside the 30 days; and a repeat buyer: "other" also bought 40 days ago.
    await buy(s.store.id, beta.id, 1, { at: new Date("2026-05-01T05:00:00Z"), email: "other@example.test" });
    for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, o3.id, to);
    await markCashCollected(db, s.ctx, s.store.id, o3.id);
    await recordRefund(db, s.ctx, s.store.id, o3.id);

    const sales = await getStoreReport(db, s.ctx, s.store.id, "sales", R30, { now: NOW });
    expect(sales.rows.map((r) => [r.day, r.orders, r.value])).toEqual([
      ["2026-06-14", 1, o3.totalMinor],
      ["2026-06-15", 2, o1.totalMinor + o2.totalMinor],
    ]);
    expect(sales.rows[1]!.discount).toBe(o1.discountMinor);
    expect(o1.discountMinor).toBeGreaterThan(0);
    expect(sales.rows[1]!.average).toBe(Math.round((o1.totalMinor + o2.totalMinor) / 2));

    const status = await getStoreReport(db, s.ctx, s.store.id, "status", R30, { now: NOW });
    expect(Object.fromEntries(status.rows.map((r) => [r.status, r.orders]))).toEqual({ Placed: 2, Shipped: 1, Cancelled: 1 });
    expect(status.rows.reduce((a, r) => a + Number(r.orders), 0)).toBe(4);

    const byRev = await getStoreReport(db, s.ctx, s.store.id, "products_revenue", R30, { now: NOW });
    // Alpha: 2 (after 10% coupon) + 1 = 3 units; cancelled 9 and out-of-range excluded. Beta: 1 unit.
    expect(byRev.rows.map((r) => [r.product, r.units])).toEqual([["Alpha", 3], ["Beta", 1]]);
    const alphaSales = Number(byRev.rows[0]!.sales);
    expect(alphaSales).toBe(2 * 10000 - o1.discountMinor + 10000);
    const byUnits = await getStoreReport(db, s.ctx, s.store.id, "products_units", R30, { now: NOW });
    expect(byUnits.rows[0]!.product).toBe("Alpha");
    const limited = await getStoreReport(db, s.ctx, s.store.id, "products_units", R30, { now: NOW, limit: 1 });
    expect(limited.rows).toHaveLength(1);
    expect(limited.truncated).toBe(true);

    const pay = await getStoreReport(db, s.ctx, s.store.id, "payments", R30, { now: NOW });
    expect(pay.rows).toHaveLength(1);
    // o3 was collected and then refunded, so its payment status is "refunded": it no longer counts as paid.
    expect(pay.rows[0]).toMatchObject({ method: "Cash on delivery", orders: 3, value: o1.totalMinor + o2.totalMinor + o3.totalMinor, paid: 0 });

    const coupons = await getStoreReport(db, s.ctx, s.store.id, "coupons", R30, { now: NOW });
    expect(coupons.rows).toEqual([{ code: "SAVE10", currency: "INR", orders: 1, discount: o1.discountMinor }]);

    const refunds = await getStoreReport(db, s.ctx, s.store.id, "refunds", { range: "custom", from: "2026-06-01", to: "2026-06-15" }, { now: new Date() });
    // The refund row is stamped with the real clock (not the test's fixed "now"), so it falls outside this June window.
    expect(refunds.rows).toEqual([]);
    const refundsToday = await getStoreReport(db, s.ctx, s.store.id, "refunds", R30, { now: new Date() });
    expect(refundsToday.rows).toHaveLength(1);
    expect(refundsToday.rows[0]).toMatchObject({ refunds: 1, amount: o3.totalMinor });

    const cust = await getStoreReport(db, s.ctx, s.store.id, "customers", R30, { now: NOW });
    const g = Object.fromEntries(cust.rows.map((r) => [r.group, r]));
    // same@ (2 orders, first ever) is new; other@ ordered 40 days ago, so repeat; the cancelled-only buyer is not counted.
    expect(g["New customers"]).toMatchObject({ customers: 1, orders: 2, value: o1.totalMinor + o2.totalMinor });
    expect(g["Repeat customers"]).toMatchObject({ customers: 1, orders: 1, value: o3.totalMinor });
  });

  it("empty store: every report is an empty table, never a zero row", async () => {
    const s = await shop();
    for (const key of REPORT_KEYS) {
      const t = await getStoreReport(db, s.ctx, s.store.id, key, R30, { now: NOW });
      expect(t.rows, key).toEqual([]);
      expect(t.summary, key).toEqual([]);
    }
  });

  it("day buckets follow the store time zone (00:10 IST is the new day, not the UTC day)", async () => {
    const s = await shop();
    const v = await product(s, "Tz", 1000);
    await buy(s.store.id, v.id, 1, { at: new Date("2026-06-14T18:40:00Z") }); // 00:10 IST on 15 June
    const sales = await getStoreReport(db, s.ctx, s.store.id, "sales", { range: "7" }, { now: NOW });
    expect(sales.rows.map((r) => r.day)).toEqual(["2026-06-15"]);
  });
});

describe("reports: date ranges are bounded and validated", () => {
  it("accepts custom ranges up to 366 days and refuses longer, reversed, future and malformed ones", async () => {
    const s = await shop();
    const ok = await getStoreReport(db, s.ctx, s.store.id, "sales", { range: "custom", from: "2025-06-15", to: "2026-06-15" }, { now: NOW });
    expect(ok.range.days).toBe(366);
    const bad = [
      { range: "custom", from: "2025-06-14", to: "2026-06-15" }, // 367 days
      { range: "custom", from: "2026-06-10", to: "2026-06-01" },
      { range: "custom", from: "2026-06-01", to: "2026-06-16" }, // future in store zone
      { range: "custom", from: "2026-13-01", to: "2026-06-15" },
      { range: "custom", from: "2026-02-30", to: "2026-06-15" },
      { range: "custom", from: "'; drop table orders;--", to: "2026-06-15" },
      { range: "custom" },
      { range: "400" },
    ];
    for (const input of bad) await expect(getStoreReport(db, s.ctx, s.store.id, "sales", input, { now: NOW }), JSON.stringify(input)).rejects.toMatchObject({ code: "validation" });
    const one = await getStoreReport(db, s.ctx, s.store.id, "sales", { range: "custom", from: "2026-06-15", to: "2026-06-15" }, { now: NOW });
    expect(one.range.days).toBe(1);
    await expect(getStoreReport(db, s.ctx, s.store.id, "nope" as never, R30)).rejects.toMatchObject({ code: "validation" });
  });
});

describe("reports: permissions and tenant isolation", () => {
  it("reports.read: owner, admin, manager, analyst yes; staff no (service refuses too)", async () => {
    const s = await shop();
    for (const r of ["owner", "admin", "manager", "analyst"] as Role[]) {
      expect(can(r, "reports.read"), r).toBe(true);
      await expect(getStoreReport(db, asRole(s.ctx, r), s.store.id, "sales", R30, { now: NOW })).resolves.toBeTruthy();
    }
    expect(can("staff", "reports.read")).toBe(false);
    await expect(getStoreReport(db, asRole(s.ctx, "staff"), s.store.id, "sales", R30)).rejects.toMatchObject({ code: "forbidden" });
    await expect(exportStoreReportCsv(db, asRole(s.ctx, "staff"), s.store.id, "sales", R30)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("another tenant's store reads as not found; its orders never leak", async () => {
    const a = await shop();
    const b = await shop();
    const v = await product(a, "Secret", 7700);
    await buy(a.store.id, v.id, 1, { at: new Date("2026-06-15T05:00:00Z") });
    await expect(getStoreReport(db, b.ctx, a.store.id, "sales", R30, { now: NOW })).rejects.toMatchObject({ code: "not_found" });
    await expect(exportStoreReportCsv(db, b.ctx, a.store.id, "sales", R30, { now: NOW })).rejects.toMatchObject({ code: "not_found" });
    const mine = await getStoreReport(db, b.ctx, b.store.id, "products_revenue", R30, { now: NOW });
    expect(mine.rows).toEqual([]);
  });

  it("a connected store has no native reports", async () => {
    const ctx = await makeTenant(db, "conn");
    const { store } = await connectCustomStore(db, ctx, { name: "Site", websiteUrl: "https://example.test" } as never);
    await expect(getStoreReport(db, ctx, store.id, "sales", R30)).rejects.toMatchObject({ code: "validation" });
  });
});

describe("reports: CSV export", () => {
  it("is formula-safe, decimal money, bounded, and audited", async () => {
    const s = await shop();
    const evil = await product(s, "=HYPERLINK(\"http://x\")", 12345);
    const plus = await product(s, "+cmd|' /C calc'!A0", 1000);
    const comma = await product(s, 'Scarf, "silk"\nline', 1000);
    await buy(s.store.id, evil.id, 1, { at: new Date("2026-06-15T05:00:00Z") });
    await buy(s.store.id, plus.id, 1, { at: new Date("2026-06-15T05:00:00Z") });
    await buy(s.store.id, comma.id, 1, { at: new Date("2026-06-15T05:00:00Z") });
    const out = await exportStoreReportCsv(db, s.ctx, s.store.id, "products_revenue", R30, { now: NOW });
    expect(out.rows).toBe(3);
    expect(out.csv.startsWith("\uFEFFProduct,Units sold,Item sales,Currency\r\n")).toBe(true);
    expect(out.csv).toContain(`"'=HYPERLINK(""http://x"")",1,123.45,INR`);
    expect(out.csv).toContain(`'+cmd|' /C calc'!A0,1,10.00,INR`);
    expect(out.csv).toContain(`"Scarf, ""silk""\nline",1,10.00,INR`);
    for (const line of out.csv.replace(/^\uFEFF/, "").split("\r\n").slice(1)) expect(/^[=+\-@]/.test(line)).toBe(false);
    expect(out.filename).toBe("products-revenue-2026-05-17-to-2026-06-15.csv");
    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.action, "report.exported"));
    expect(log).toMatchObject({ tenantId: s.ctx.tenantId, storeId: s.store.id, targetId: "products_revenue" });
  });

  it("an empty report exports headers only", async () => {
    const s = await shop();
    const t = await getStoreReport(db, s.ctx, s.store.id, "coupons", R30, { now: NOW });
    expect(reportToCsv(t)).toBe("\uFEFFCoupon code,Orders,Discount given,Currency\r\n");
  });
});
