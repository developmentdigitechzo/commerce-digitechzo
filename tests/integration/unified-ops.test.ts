import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, counterSales, dayClosings, inventoryLevels, orders, stockAuditLines, stockAudits, stockMovements, stores, variants, type Role } from "@/server/db/schema";
import { adjustStock, createProduct, createVariant } from "@/server/modules/catalogue";
import { createDiscount } from "@/server/modules/discounts";
import { createNativeStore } from "@/server/modules/stores";
import { CartNotOrderableError, quoteCart } from "@/server/modules/order-quote";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { getInvoiceForMerchant } from "@/server/modules/order-invoice";
import { advanceOrderStatus, placeOrder } from "@/server/modules/orders";
import { createCounterSale, dayWindowOf, listCounterSales, localDateOf, quoteCounterBill, searchCounterItems, voidCounterSale } from "@/server/modules/counter";
import { applyStockAudit, cancelStockAudit, createStockAudit, currentStockAudit, getStockAudit, reviewStockAudit, saveCounts, startCounting } from "@/server/modules/stock-audit";
import { closeDay, getDayStatus, reopenDay } from "@/server/modules/day-close";
import { createReturnForOrder } from "@/server/modules/order-returns";
import { actions, can } from "@/server/tenancy/permissions";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const profile = { name: "Counter Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
let n = 0;
const key = () => `bill-${++n}-${Math.random().toString(36).slice(2, 10)}`;

async function shop(opts: { stock?: number; price?: number; tax?: number } = {}) {
  const ctx = await makeTenant(db, "ops");
  const store = await createNativeStore(db, ctx, profile);
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: false, taxRateBp: opts.tax ?? 0, pickupEnabled: true });
  const product = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: opts.price ?? 50000, status: "active" });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `SC-${++n}`, title: "Default", initialStock: opts.stock ?? 10 });
  return { ctx, store, product, variant };
}
type Shop = Awaited<ReturnType<typeof shop>>;
async function extra(s: Shop, price = 20000, stock = 5, over: Record<string, unknown> = {}) {
  const p = await createProduct(db, s.ctx, s.store.id, { name: `Mug ${++n}`, basePriceMinor: price, status: "active" });
  const { variant } = await createVariant(db, s.ctx, s.store.id, p.id, { sku: `MG-${++n}`, title: "Default", initialStock: stock, ...over });
  return variant;
}
const onHand = async (s: Shop, variantId: string) => (await db.select().from(inventoryLevels).where(and(eq(inventoryLevels.storeId, s.store.id), eq(inventoryLevels.variantId, variantId))))[0]!.onHand;
const bill = (s: Shop, lines: { variantId: string; quantity: number }[], over: Record<string, unknown> = {}) =>
  createCounterSale(db, s.ctx, s.store.id, { billKey: key(), lines, tender: "cash", ...over });

describe("permissions", () => {
  it("staff bill and count; only owner/admin/manager close and void; analysts do neither", () => {
    expect(actions).toContain("counter.bill");
    for (const r of ["owner", "admin", "manager", "staff"] as const) {
      expect(can(r, "counter.bill")).toBe(true);
      expect(can(r, "stock.audit")).toBe(true);
    }
    expect(can("analyst", "counter.bill")).toBe(false);
    expect(can("analyst", "stock.audit")).toBe(false);
    expect(can("staff", "day.close")).toBe(false);
    expect(can("analyst", "day.close")).toBe(false);
    for (const r of ["owner", "admin", "manager"] as const) {
      expect(can(r, "day.close")).toBe(true);
      expect(can(r, "orders.refund")).toBe(true);
    }
    expect(can("staff", "orders.refund")).toBe(false);
  });
});

describe("counter billing", () => {
  it("totals equal the online store for the same cart (tax, coupon), and the bill is a normal order with an invoice", async () => {
    const s = await shop({ price: 50000, tax: 1800 });
    const v2 = await extra(s, 19900, 8);
    await createDiscount(db, s.ctx, s.store.id, { code: "TEN", type: "percentage", value: 1000 } as never);
    const lines = [
      { variantId: s.variant.id, quantity: 2 },
      { variantId: v2.id, quantity: 3 },
    ];
    const online = await quoteCart(db, s.store.id, lines, { couponCode: "TEN", shippingOptionId: "pickup" });
    const counter = await quoteCounterBill(db, s.ctx, s.store.id, { lines, couponCode: "TEN" });
    expect(counter.totalMinor).toBe(online.totalMinor);
    expect(counter.taxMinor).toBe(online.taxMinor);
    expect(counter.discountMinor).toBe(online.discountMinor);
    expect(counter.shippingMinor).toBe(0);

    const r = await bill(s, lines, { couponCode: "ten", tender: "cash", tenderedMinor: online.totalMinor + 5000, customerName: "Ravi", customerPhone: "+91 98765 43210" });
    expect(r.order).toMatchObject({ source: "counter", paymentMethod: "counter", paymentStatus: "paid", status: "delivered", totalMinor: online.totalMinor, taxMinor: online.taxMinor, discountMinor: online.discountMinor, contactName: "Ravi", contactPhone: "+919876543210" });
    expect(r.order.invoiceNumber).toBe(1);
    expect(r.sale).toMatchObject({ tender: "cash", changeMinor: 5000, tenderedMinor: online.totalMinor + 5000 });
    expect(await onHand(s, s.variant.id)).toBe(8);
    expect(await onHand(s, v2.id)).toBe(5);
    const mv = await db.select().from(stockMovements).where(and(eq(stockMovements.storeId, s.store.id), eq(stockMovements.variantId, s.variant.id)));
    expect(mv.map((m) => m.reason).sort()).toEqual(["initial", "sold"]);
    const inv = await getInvoiceForMerchant(db, s.ctx, s.store.id, r.order.id);
    expect(inv.invoiceNumber).toBe(1);
    expect(inv.totalMinor).toBe(online.totalMinor);
  });

  it("walk-in bills need no customer details; invoice numbers are gap-free across counter and online shipping", async () => {
    const s = await shop();
    const a = await bill(s, [{ variantId: s.variant.id, quantity: 1 }], { tender: "upi" });
    const b = await bill(s, [{ variantId: s.variant.id, quantity: 1 }], { tender: "card" });
    expect(a.order.contactName).toBe("Walk-in customer");
    expect([a.order.invoiceNumber, b.order.invoiceNumber]).toEqual([1, 2]);
    expect(a.sale.tenderedMinor).toBe(a.order.totalMinor);
    expect(a.sale.changeMinor).toBe(0);
    const online = await placeOrder(db, { storeId: s.store.id, idempotencyKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], customer: { name: "Asha", email: "asha@example.test", marketingConsent: false }, shippingAddress: { line1: "12 Test Street", city: "Pune", postalCode: "411001", country: "IN", stateCode: "MH" }, paymentMethod: "cod" });
    for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, online.order.id, to);
    const shipped = (await db.select().from(orders).where(eq(orders.id, online.order.id)))[0]!;
    expect(shipped.invoiceNumber).toBe(3);
    const c = await bill(s, [{ variantId: s.variant.id, quantity: 1 }]);
    expect(c.order.invoiceNumber).toBe(4);
  });

  it("rejects short cash, a changed total and unknown coupons without touching stock", async () => {
    const s = await shop({ price: 10000 });
    const lines = [{ variantId: s.variant.id, quantity: 2 }];
    await expect(bill(s, lines, { tender: "cash", tenderedMinor: 100 })).rejects.toMatchObject({ code: "validation" });
    await expect(bill(s, lines, { expectedTotalMinor: 1 })).rejects.toBeInstanceOf(CartNotOrderableError);
    await expect(bill(s, lines, { couponCode: "NOPE" })).rejects.toMatchObject({ code: "validation" });
    expect(await onHand(s, s.variant.id)).toBe(10);
  });

  it("never sells below zero: the last unit sells once, even concurrently", async () => {
    const s = await shop({ stock: 1 });
    const lines = [{ variantId: s.variant.id, quantity: 1 }];
    const results = await Promise.allSettled([bill(s, lines), bill(s, lines), bill(s, lines)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await onHand(s, s.variant.id)).toBe(0);
    await expect(bill(s, [{ variantId: s.variant.id, quantity: 1 }])).rejects.toBeInstanceOf(CartNotOrderableError);
    const bills = await listCounterSales(db, s.ctx, s.store.id);
    expect(bills).toHaveLength(1);
  });

  it("is idempotent per bill key and refuses a reused key for a different cart", async () => {
    const s = await shop();
    const k = key();
    const first = await createCounterSale(db, s.ctx, s.store.id, { billKey: k, lines: [{ variantId: s.variant.id, quantity: 2 }], tender: "cash" });
    const again = await createCounterSale(db, s.ctx, s.store.id, { billKey: k, lines: [{ variantId: s.variant.id, quantity: 2 }], tender: "cash" });
    expect(again.replayed).toBe(true);
    expect(again.order.id).toBe(first.order.id);
    expect(await onHand(s, s.variant.id)).toBe(8);
    await expect(createCounterSale(db, s.ctx, s.store.id, { billKey: k, lines: [{ variantId: s.variant.id, quantity: 1 }], tender: "cash" })).rejects.toMatchObject({ code: "conflict" });
    const both = await Promise.all([1, 2].map(() => createCounterSale(db, s.ctx, s.store.id, { billKey: "same-key-1234", lines: [{ variantId: s.variant.id, quantity: 1 }], tender: "card" })));
    expect(both[0]!.order.id).toBe(both[1]!.order.id);
    expect(await onHand(s, s.variant.id)).toBe(7);
  });

  it("searches by SKU or name, exact SKU first, active items only", async () => {
    const s = await shop();
    const v2 = await extra(s);
    const bySku = await searchCounterItems(db, s.ctx, s.store.id, s.variant.sku.toLowerCase());
    expect(bySku[0]).toMatchObject({ variantId: s.variant.id, onHand: 10 });
    expect((await searchCounterItems(db, s.ctx, s.store.id, "Mug")).map((i) => i.variantId)).toEqual([v2.id]);
    expect((await searchCounterItems(db, s.ctx, s.store.id, "%")).length).toBe(0);
  });

  it("void restores stock once, records the refund, and only owner/admin/manager may void", async () => {
    const s = await shop({ price: 30000 });
    const r = await bill(s, [{ variantId: s.variant.id, quantity: 3 }]);
    expect(await onHand(s, s.variant.id)).toBe(7);
    await expect(voidCounterSale(db, asRole(s.ctx, "staff"), s.store.id, r.order.id, "Wrong item")).rejects.toMatchObject({ code: "forbidden" });
    const v = await voidCounterSale(db, asRole(s.ctx, "manager"), s.store.id, r.order.id, "Wrong item");
    expect(v.sale.voidedAt).not.toBeNull();
    expect(v.order).toMatchObject({ status: "cancelled", paymentStatus: "refunded", refundedMinor: r.order.totalMinor });
    expect(await onHand(s, s.variant.id)).toBe(10);
    const again = await voidCounterSale(db, s.ctx, s.store.id, r.order.id, "Wrong item");
    expect(again.replayed).toBe(true);
    expect(await onHand(s, s.variant.id)).toBe(10);
    const logs = await db.select().from(auditLogs).where(and(eq(auditLogs.storeId, s.store.id), eq(auditLogs.action, "counter.sale_voided")));
    expect(logs).toHaveLength(1);
  });

  it("role checks: staff bill, analysts cannot", async () => {
    const s = await shop();
    const staff = asRole(s.ctx, "staff");
    const r = await createCounterSale(db, staff, s.store.id, { billKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], tender: "cash" });
    expect(r.sale.soldByUserId).toBe(staff.userId);
    await expect(createCounterSale(db, asRole(s.ctx, "analyst"), s.store.id, { billKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], tender: "cash" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(searchCounterItems(db, asRole(s.ctx, "analyst"), s.store.id, "")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("another tenant sees not_found, and the composite keys refuse cross-tenant rows", async () => {
    const a = await shop();
    const b = await shop();
    const r = await bill(a, [{ variantId: a.variant.id, quantity: 1 }]);
    const nf = { code: "not_found" };
    await expect(createCounterSale(db, b.ctx, a.store.id, { billKey: key(), lines: [{ variantId: a.variant.id, quantity: 1 }], tender: "cash" })).rejects.toMatchObject(nf);
    await expect(voidCounterSale(db, b.ctx, a.store.id, r.order.id, "Because")).rejects.toMatchObject(nf);
    await expect(listCounterSales(db, b.ctx, a.store.id)).rejects.toMatchObject(nf);
    await expect(searchCounterItems(db, b.ctx, a.store.id, "")).rejects.toMatchObject(nf);
    // Same tenant, other store's bill id: not found too.
    await expect(voidCounterSale(db, a.ctx, a.store.id, crypto.randomUUID(), "Because")).rejects.toMatchObject(nf);
    // Database level: tenant B cannot own a row in tenant A's store.
    await expect(
      db.insert(counterSales).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, orderId: r.order.id, billKey: "x-cross-1", tender: "cash", tenderedMinor: 1, businessDate: "2026-01-01", soldByUserId: "u" }),
    ).rejects.toThrow();
  });
});

describe("stock audit", () => {
  it("runs draft -> counting -> reviewed -> applied, applies variances once, and is audited", async () => {
    const s = await shop({ stock: 10 });
    const v2 = await extra(s, 20000, 5);
    const untracked = await extra(s, 100, 0, { trackStock: false });
    const a = await createStockAudit(db, s.ctx, s.store.id, "Shelf count");
    await expect(createStockAudit(db, s.ctx, s.store.id)).rejects.toMatchObject({ code: "conflict" });
    await expect(saveCounts(db, s.ctx, s.store.id, a.id, [{ variantId: s.variant.id, countedQty: 1 }])).rejects.toMatchObject({ code: "conflict" });
    const started = await startCounting(db, s.ctx, s.store.id, a.id);
    expect(started.lines.map((l) => l.variantId).sort()).toEqual([s.variant.id, v2.id].sort());
    expect(started.lines.some((l) => l.variantId === untracked.id)).toBe(false);
    await expect(reviewStockAudit(db, s.ctx, s.store.id, a.id)).rejects.toMatchObject({ code: "validation" });
    await saveCounts(db, asRole(s.ctx, "staff"), s.store.id, a.id, [
      { variantId: s.variant.id, countedQty: 8 },
      { variantId: v2.id, countedQty: 5 },
    ]);
    await expect(saveCounts(db, s.ctx, s.store.id, a.id, [{ variantId: s.variant.id, countedQty: -1 }])).rejects.toMatchObject({ code: "validation" });
    // A sale made after counting started is part of the system figure at review time.
    await bill(s, [{ variantId: s.variant.id, quantity: 1 }]);
    const review = await reviewStockAudit(db, asRole(s.ctx, "staff"), s.store.id, a.id);
    const l1 = review.lines.find((l) => l.variantId === s.variant.id)!;
    expect(l1).toMatchObject({ systemQty: 9, countedQty: 8, variance: -1 });
    expect(review.totals).toMatchObject({ counted: 2, withVariance: 1, shortUnits: 1, surplusUnits: 0, netUnits: -1 });
    await expect(saveCounts(db, s.ctx, s.store.id, a.id, [{ variantId: s.variant.id, countedQty: 9 }])).rejects.toMatchObject({ code: "conflict" });
    // Staff count, a manager approves.
    await expect(applyStockAudit(db, asRole(s.ctx, "staff"), s.store.id, a.id)).rejects.toMatchObject({ code: "forbidden" });
    const done = await applyStockAudit(db, s.ctx, s.store.id, a.id);
    expect(done.audit.status).toBe("applied");
    expect(await onHand(s, s.variant.id)).toBe(8);
    expect(await onHand(s, v2.id)).toBe(5);
    const mv = await db.select().from(stockMovements).where(and(eq(stockMovements.storeId, s.store.id), eq(stockMovements.reason, "stock_audit")));
    expect(mv).toHaveLength(1);
    expect(mv[0]).toMatchObject({ delta: -1, variantId: s.variant.id });
    await expect(applyStockAudit(db, s.ctx, s.store.id, a.id)).rejects.toMatchObject({ code: "conflict" });
    await expect(Promise.all([applyStockAudit(db, s.ctx, s.store.id, a.id), applyStockAudit(db, s.ctx, s.store.id, a.id)])).rejects.toBeTruthy();
    expect(await onHand(s, s.variant.id)).toBe(8);
    expect(await currentStockAudit(db, s.ctx, s.store.id)).toBeNull();
    const logs = await db.select().from(auditLogs).where(and(eq(auditLogs.storeId, s.store.id), eq(auditLogs.targetType, "stock_audit")));
    expect(logs.map((l) => l.action).sort()).toEqual(["stock_audit.applied", "stock_audit.counting_started", "stock_audit.created", "stock_audit.reviewed"]);
    // A new audit may start once the last one is final.
    await expect(createStockAudit(db, s.ctx, s.store.id)).resolves.toBeTruthy();
  });

  it("applies concurrently exactly once", async () => {
    const s = await shop({ stock: 4 });
    const a = await createStockAudit(db, s.ctx, s.store.id);
    await startCounting(db, s.ctx, s.store.id, a.id);
    await saveCounts(db, s.ctx, s.store.id, a.id, [{ variantId: s.variant.id, countedQty: 10 }]);
    await reviewStockAudit(db, s.ctx, s.store.id, a.id);
    const r = await Promise.allSettled([applyStockAudit(db, s.ctx, s.store.id, a.id), applyStockAudit(db, s.ctx, s.store.id, a.id)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await onHand(s, s.variant.id)).toBe(10);
  });

  it("refuses an apply that would push stock below zero and changes nothing", async () => {
    const s = await shop({ stock: 5 });
    const a = await createStockAudit(db, s.ctx, s.store.id);
    await startCounting(db, s.ctx, s.store.id, a.id);
    await saveCounts(db, s.ctx, s.store.id, a.id, [{ variantId: s.variant.id, countedQty: 0 }]);
    await reviewStockAudit(db, s.ctx, s.store.id, a.id);
    await adjustStock(db, s.ctx, s.store.id, s.variant.id, { delta: -4, reason: "damaged" });
    await expect(applyStockAudit(db, s.ctx, s.store.id, a.id)).rejects.toMatchObject({ code: "conflict" });
    expect(await onHand(s, s.variant.id)).toBe(1);
    expect((await getStockAudit(db, s.ctx, s.store.id, a.id)).audit.status).toBe("reviewed");
    await cancelStockAudit(db, s.ctx, s.store.id, a.id);
    expect((await getStockAudit(db, s.ctx, s.store.id, a.id)).audit.status).toBe("cancelled");
  });

  it("is tenant-isolated and permission-checked", async () => {
    const a = await shop();
    const b = await shop();
    const audit = await createStockAudit(db, a.ctx, a.store.id);
    await expect(createStockAudit(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getStockAudit(db, b.ctx, b.store.id, audit.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(startCounting(db, b.ctx, b.store.id, audit.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(createStockAudit(db, asRole(a.ctx, "analyst"), a.store.id)).rejects.toMatchObject({ code: "forbidden" });
    await startCounting(db, a.ctx, a.store.id, audit.id);
    await expect(
      db.insert(stockAudits).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, title: "x", createdByUserId: "u" }),
    ).rejects.toThrow();
    const line = (await db.select().from(stockAuditLines).where(eq(stockAuditLines.auditId, audit.id)))[0]!;
    await expect(
      db.insert(stockAuditLines).values({ tenantId: b.ctx.tenantId, storeId: b.store.id, auditId: audit.id, variantId: line.variantId, sku: "S", label: "L", systemQty: 1 }),
    ).rejects.toThrow();
  });
});

describe("day closing", () => {
  it("summarises by payment method, closes once, is immutable, and only the owner reopens", async () => {
    const s = await shop({ price: 10000 });
    const lines = (q: number) => [{ variantId: s.variant.id, quantity: q }];
    await bill(s, lines(2), { tender: "cash" }); // 20000 cash
    await bill(s, lines(1), { tender: "cash" }); // 10000 cash
    await bill(s, lines(1), { tender: "card" }); // 10000 card
    await bill(s, lines(3), { tender: "upi" }); // 30000 upi
    const toVoid = await bill(s, lines(1), { tender: "cash" }); // 10000 cash, voided
    await voidCounterSale(db, s.ctx, s.store.id, toVoid.order.id, "Customer changed mind");
    const live = await getDayStatus(db, s.ctx, s.store.id);
    expect(live.closing).toBeNull();
    expect(live.summary.counter.cash).toEqual({ count: 3, totalMinor: 40000 });
    expect(live.summary.counter.card).toEqual({ count: 1, totalMinor: 10000 });
    expect(live.summary.counter.upi).toEqual({ count: 1, totalMinor: 30000 });
    expect(live.summary.salesMinor).toBe(80000);
    expect(live.summary.refundsMinor).toBe(10000);
    expect(live.summary.cashRefundsMinor).toBe(10000);
    expect(live.summary.voidedCounterBills).toBe(1);
    expect(live.expectedCashMinor).toBe(30000);

    await expect(closeDay(db, asRole(s.ctx, "staff"), s.store.id, { date: live.date, countedCashMinor: 30000 })).rejects.toMatchObject({ code: "forbidden" });
    await expect(closeDay(db, s.ctx, s.store.id, { date: "2999-01-01", countedCashMinor: 1 })).rejects.toMatchObject({ code: "validation" });
    const closed = await closeDay(db, asRole(s.ctx, "manager"), s.store.id, { date: live.date, countedCashMinor: 29500, note: "Short by 5" });
    expect(closed).toMatchObject({ status: "closed", expectedCashMinor: 30000, countedCashMinor: 29500, varianceMinor: -500, revision: 1 });
    await expect(closeDay(db, s.ctx, s.store.id, { date: live.date, countedCashMinor: 30000 })).rejects.toMatchObject({ code: "conflict" });
    // Closed days do not change: no new bill, no void.
    await expect(bill(s, lines(1))).rejects.toMatchObject({ code: "conflict" });
    const other = await bill(s, lines(1), { billKey: key() }).catch((e) => e);
    expect(other).toMatchObject({ code: "conflict" });
    const stored = await getDayStatus(db, s.ctx, s.store.id, live.date);
    expect(stored.summary.salesMinor).toBe(80000);
    expect(stored.closing?.varianceMinor).toBe(-500);
    // Reopen: owner only, with a reason, audited.
    await expect(reopenDay(db, asRole(s.ctx, "admin"), s.store.id, live.date, "Miscounted")).rejects.toMatchObject({ code: "forbidden" });
    await expect(reopenDay(db, s.ctx, s.store.id, live.date, "x")).rejects.toMatchObject({ code: "validation" });
    const reopened = await reopenDay(db, s.ctx, s.store.id, live.date, "Miscounted the till");
    expect(reopened.status).toBe("reopened");
    const logs = await db.select().from(auditLogs).where(and(eq(auditLogs.storeId, s.store.id), eq(auditLogs.action, "day.reopened")));
    expect(logs).toHaveLength(1);
    await bill(s, lines(1), { tender: "cash" }); // 10000 more cash
    const again = await closeDay(db, s.ctx, s.store.id, { date: live.date, countedCashMinor: 40000 });
    expect(again).toMatchObject({ revision: 2, status: "closed", expectedCashMinor: 40000, varianceMinor: 0 });
    expect((await db.select().from(dayClosings).where(eq(dayClosings.storeId, s.store.id))).length).toBe(1);
  });

  it("is tenant-isolated and can only be closed for a store-local date that exists", async () => {
    const a = await shop();
    const b = await shop();
    await expect(getDayStatus(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(closeDay(db, b.ctx, a.store.id, { date: "2026-01-01", countedCashMinor: 0 })).rejects.toMatchObject({ code: "not_found" });
    await expect(reopenDay(db, b.ctx, a.store.id, "2026-01-01", "Because")).rejects.toMatchObject({ code: "not_found" });
    await expect(getDayStatus(db, a.ctx, a.store.id, "2026-02-30")).rejects.toMatchObject({ code: "validation" });
    await expect(
      db.insert(dayClosings).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, businessDate: "2026-01-01", summary: {} as never, expectedCashMinor: 0, countedCashMinor: 0, varianceMinor: 0, closedByUserId: "u", closedAt: new Date() }),
    ).rejects.toThrow();
  });

  it("computes store-local day windows (Asia/Kolkata is UTC+5:30, no DST)", () => {
    const w = dayWindowOf("2026-03-10", "Asia/Kolkata");
    expect(w.from.toISOString()).toBe("2026-03-09T18:30:00.000Z");
    expect(w.to.toISOString()).toBe("2026-03-10T18:30:00.000Z");
    expect(localDateOf(new Date("2026-03-09T19:00:00Z"), "Asia/Kolkata")).toBe("2026-03-10");
    const ny = dayWindowOf("2026-03-08", "America/New_York"); // DST starts this day: 23 hours
    expect((ny.to.getTime() - ny.from.getTime()) / 3_600_000).toBe(23);
    const kir = dayWindowOf("2026-03-10", "Pacific/Kiritimati"); // UTC+14
    expect(kir.from.toISOString()).toBe("2026-03-09T10:00:00.000Z");
  });
});

describe("assistant actions", () => {
  const envFor = (s: Shop, role: Role = "owner") => ({ db, ctx: asRole(s.ctx, role), activeStoreId: s.store.id, now: new Date(), idempotencyKey: `t-${Math.random()}` });
  const run = async (name: string, env: ReturnType<typeof envFor>, input: Record<string, unknown>) => {
    const { getRegistry } = await import("@/server/assistant/actions");
    const a = getRegistry().get(name)!;
    return a.execute(env, a.input.parse(input));
  };

  it("reads counter sales, stock count status and the day summary; closing needs a confirmation card", async () => {
    const s = await shop({ price: 10000 });
    await bill(s, [{ variantId: s.variant.id, quantity: 2 }], { tender: "cash" });
    await bill(s, [{ variantId: s.variant.id, quantity: 1 }], { tender: "upi" });
    const today = await run("counter.today", envFor(s), {});
    expect(today).toMatchObject({ status: "done", data: { bills: 2, cashMinor: 20000, upiMinor: 10000, totalMinor: 30000 } });
    expect(JSON.stringify((today as { data: unknown }).data)).not.toMatch(/Walk-in|walk-in/);
    expect(await run("stock.audit_status", envFor(s), {})).toMatchObject({ status: "done", data: { inProgress: false } });
    const sum = await run("day.summary", envFor(s), {});
    expect(sum).toMatchObject({ status: "done", data: { salesMinor: 30000, expectedCashMinor: 20000, state: "open" } });

    const { getRegistry } = await import("@/server/assistant/actions");
    const close = getRegistry().get("day.close")!;
    expect(close.confirm).toBe(true);
    expect(close.preview).toBeTypeOf("function");
    const card = await close.preview!(envFor(s), close.input.parse({ cashCounted: "200" }));
    expect(card).toMatchObject({ title: "Close the day?", confirmLabel: "Close the day" });
    // Not closed by preview.
    expect((await db.select().from(dayClosings).where(eq(dayClosings.storeId, s.store.id))).length).toBe(0);
    await expect(run("day.close", envFor(s, "staff"), { cashCounted: 200 })).rejects.toMatchObject({ code: "forbidden" });
    const done = await run("day.close", envFor(s), { cashCounted: "200" });
    expect(done).toMatchObject({ status: "done", data: { varianceMinor: 0 } });
    // Cross-tenant: another tenant's workspace never resolves this store.
    const other = await shop();
    const leak = await run("day.summary", { ...envFor(other), activeStoreId: s.store.id }, {});
    expect(leak).toMatchObject({ data: { salesMinor: 0 }, target: { storeId: other.store.id } });
  });
});

describe("review fixes", () => {
  it("a bill that already has a return filed cannot be voided (no double restock)", async () => {
    const s = await shop({ stock: 5 });
    const r = await bill(s, [{ variantId: s.variant.id, quantity: 3 }]);
    const item = (await db.query.orderItems.findFirst({ where: (o, { eq: e }) => e(o.orderId, r.order.id) }))!;
    const filed = await createReturnForOrder(db, s.ctx, s.store.id, r.order.id, { items: [{ orderItemId: item.id, quantity: 1 }], reason: "Too big", resolution: "refund", idempotencyKey: `ret-${key()}` });
    expect(filed.items).toHaveLength(1);
    await expect(voidCounterSale(db, s.ctx, s.store.id, r.order.id, "Wrong bill")).rejects.toMatchObject({ code: "conflict" });
    expect(await onHand(s, s.variant.id)).toBe(2);
  });
  it("closing the day waits for in-flight bills and a bill after the close is refused", async () => {
    const s = await shop({ stock: 5 });
    const date = localDateOf(new Date(), "Asia/Kolkata");
    await Promise.allSettled([
      bill(s, [{ variantId: s.variant.id, quantity: 1 }]),
      closeDay(db, s.ctx, s.store.id, { date, countedCashMinor: 0 }),
    ]);
    const row = (await db.select().from(dayClosings).where(eq(dayClosings.storeId, s.store.id)))[0];
    expect(row?.status).toBe("closed");
    await expect(bill(s, [{ variantId: s.variant.id, quantity: 1 }])).rejects.toMatchObject({ code: "conflict" });
  });
  it("two people starting a count at the same moment get one audit", async () => {
    const s = await shop();
    const r = await Promise.allSettled([createStockAudit(db, s.ctx, s.store.id, "A"), createStockAudit(db, s.ctx, s.store.id, "B")]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "conflict" });
  });

  it("applying a count leaves a variant alone once stock tracking was switched off", async () => {
    const s = await shop({ stock: 10 });
    const other = await extra(s, 20000, 5);
    const a = await createStockAudit(db, s.ctx, s.store.id, "Untracked check");
    await startCounting(db, s.ctx, s.store.id, a.id);
    await saveCounts(db, s.ctx, s.store.id, a.id, [{ variantId: s.variant.id, countedQty: 2 }, { variantId: other.id, countedQty: 4 }]);
    await reviewStockAudit(db, s.ctx, s.store.id, a.id);
    await db.update(variants).set({ trackStock: false }).where(eq(variants.id, s.variant.id));
    await applyStockAudit(db, s.ctx, s.store.id, a.id);
    expect(await onHand(s, s.variant.id)).toBe(10);
    expect(await onHand(s, other.id)).toBe(4);
  });
});
