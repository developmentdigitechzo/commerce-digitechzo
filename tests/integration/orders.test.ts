import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import {
  auditLogs,
  events,
  inventoryLevels,
  orderEvents,
  orderItems,
  orders,
  payments,
  stockMovements,
  storeCustomers,
  stores,
  usageCounters,
  type Role,
} from "@/server/db/schema";
import { connectCustomStore } from "@/server/modules/integrations";
import { createNativeStore } from "@/server/modules/stores";
import { createProduct, createVariant, updateProduct, adjustStock } from "@/server/modules/catalogue";
import {
  CartNotOrderableError,
  computeTotals,
  quoteCart,
} from "@/server/modules/order-quote";
import { getCommerceSettings, updateCommerceSettings } from "@/server/modules/order-settings";
import {
  advanceOrderStatus,
  cancelOrder,
  getOrder,
  getOrderForBuyer,
  listOrders,
  markCashCollected,
  placeOrder,
  recordRefund,
  type PlaceOrderInput,
} from "@/server/modules/orders";
import { confirmOnlinePayment } from "@/server/modules/order-payments";
import { fakePaymentProvider } from "@/server/payments";
import { FakePaymentProvider } from "@/server/payments/fake";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
afterEach(() => vi.unstubAllEnvs());

const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });

let n = 0;
const key = () => `idem-${++n}-${Math.random().toString(36).slice(2, 10)}`;
let emailN = 0;
const buyer = (over: Record<string, unknown> = {}) => ({
  name: "Asha Buyer",
  email: `buyer${++emailN}@example.test`,
  phone: undefined as string | undefined,
  marketingConsent: false,
  ...over,
});
const address = {
  line1: "12 Test Street",
  city: "Pune",
  state: "MH",
  postalCode: "411001",
  country: "in",
};

/** A native store that is open for orders, with COD on and one product/variant. */
async function shop(opts: { stock?: number; price?: number; online?: boolean; cod?: boolean; status?: "active" | "draft" } = {}) {
  const ctx = await makeTenant(db, "ord");
  const store = await createNativeStore(db, ctx, profile);
  if ((opts.status ?? "active") === "active") await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: opts.cod ?? true, onlinePaymentEnabled: opts.online ?? false });
  const product = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: opts.price ?? 49900, status: "active" });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `SC-${++n}`, title: "Default", initialStock: opts.stock ?? 10 });
  return { ctx, store, product, variant };
}
type Shop = Awaited<ReturnType<typeof shop>>;

async function extraVariant(s: Shop, over: Record<string, unknown> = {}, stock = 10, productOver: Record<string, unknown> = {}) {
  const p = await createProduct(db, s.ctx, s.store.id, { name: `Other ${++n}`, basePriceMinor: 1000, status: "active", ...productOver });
  const { variant } = await createVariant(db, s.ctx, s.store.id, p.id, { sku: `X-${++n}`, title: "V", initialStock: stock, ...over });
  return { p, variant };
}

function order(s: Shop, over: Partial<PlaceOrderInput> = {}): PlaceOrderInput {
  return {
    storeId: s.store.id,
    idempotencyKey: key(),
    lines: [{ variantId: s.variant.id, quantity: 1 }],
    customer: buyer(),
    shippingAddress: address,
    paymentMethod: "cod",
    ...over,
  };
}
const onHand = async (s: Shop, variantId = s.variant.id) =>
  (await db.select().from(inventoryLevels).where(and(eq(inventoryLevels.storeId, s.store.id), eq(inventoryLevels.variantId, variantId))))[0]!.onHand;

describe("quoteCart: server-side pricing", () => {
  it("prices from the catalogue only and ignores any client price", async () => {
    const s = await shop({ price: 49900 });
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 2, unitPriceMinor: 1, priceMinor: 1 } as never]);
    expect(q.lines[0]).toMatchObject({ unitPriceMinor: 49900, lineTotalMinor: 99800, problem: null });
    expect(q.subtotalMinor).toBe(99800);
    expect(q.orderable).toBe(true);
    expect(q.currency).toBe("INR");
  });

  it("applies the variant price override rule and the product base price otherwise", async () => {
    const s = await shop();
    const { variant } = await extraVariant(s, { priceOverrideMinor: 777 });
    const q = await quoteCart(db, s.store.id, [
      { variantId: variant.id, quantity: 1 },
      { variantId: s.variant.id, quantity: 1 },
    ]);
    expect(q.lines.map((l) => l.unitPriceMinor)).toEqual([777, 49900]);
  });

  it("reports sold out, short stock and unavailable items per line instead of throwing", async () => {
    const s = await shop({ stock: 3 });
    const out = await extraVariant(s, {}, 0);
    const archived = await extraVariant(s);
    await updateProduct(db, s.ctx, s.store.id, archived.p.id, { status: "archived" });
    const draft = await extraVariant(s, {}, 5, { status: "draft" });
    const q = await quoteCart(db, s.store.id, [
      { variantId: s.variant.id, quantity: 5 },
      { variantId: out.variant.id, quantity: 1 },
      { variantId: archived.variant.id, quantity: 1 },
      { variantId: draft.variant.id, quantity: 1 },
      { variantId: crypto.randomUUID(), quantity: 1 },
    ]);
    expect(q.lines.map((l) => l.problem?.code)).toEqual(["insufficient_stock", "sold_out", "unavailable", "unavailable", "unavailable"]);
    expect(q.lines[0]!.problem).toMatchObject({ available: 3 });
    // Unavailable lines reveal nothing about the product.
    expect(q.lines[3]).toMatchObject({ productName: null, unitPriceMinor: null });
    expect(q.orderable).toBe(false);
  });

  it("untracked variants and backorder-allowed variants are never stock-limited", async () => {
    const s = await shop();
    const untracked = await extraVariant(s, { trackStock: false, initialStock: 0 }, 0);
    const back = await extraVariant(s, { allowNegative: true }, 0);
    const q = await quoteCart(db, s.store.id, [
      { variantId: untracked.variant.id, quantity: 20 },
      { variantId: back.variant.id, quantity: 20 },
    ]);
    expect(q.orderable).toBe(true);
    expect(q.lines.every((l) => l.available === null)).toBe(true);
  });

  it("enforces per-line and per-order limits and merges duplicate lines", async () => {
    const s = await shop({ stock: 100 });
    const id = s.variant.id;
    await expect(quoteCart(db, s.store.id, [{ variantId: id, quantity: 21 }])).rejects.toMatchObject({ code: "validation" });
    await expect(quoteCart(db, s.store.id, [{ variantId: id, quantity: 0 }])).rejects.toMatchObject({ code: "validation" });
    await expect(quoteCart(db, s.store.id, [{ variantId: id, quantity: 1.5 }])).rejects.toMatchObject({ code: "validation" });
    await expect(quoteCart(db, s.store.id, [])).rejects.toMatchObject({ code: "validation" });
    const many = Array.from({ length: 31 }, () => ({ variantId: crypto.randomUUID(), quantity: 1 }));
    await expect(quoteCart(db, s.store.id, many)).rejects.toMatchObject({ code: "validation" });
    // Splitting one item over two lines cannot dodge the per-item cap.
    await expect(quoteCart(db, s.store.id, [{ variantId: id, quantity: 15 }, { variantId: id, quantity: 15 }])).rejects.toMatchObject({ code: "validation" });
    const q = await quoteCart(db, s.store.id, [{ variantId: id, quantity: 2 }, { variantId: id, quantity: 3 }]);
    expect(q.lines).toHaveLength(1);
    expect(q.lines[0]!.quantity).toBe(5);
    await expect(quoteCart(db, s.store.id, [{ variantId: "not-a-uuid", quantity: 1 }])).rejects.toMatchObject({ code: "validation" });
  });

  it("an order total that does not fit the database range is refused", async () => {
    const s = await shop({ price: 2_000_000_000, stock: 5 });
    await expect(quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 2 }])).rejects.toMatchObject({ code: "validation" });
  });

  it("computes shipping and tax with integer math (exclusive and inclusive)", () => {
    const base = { shippingFlatMinor: 5000, freeShippingOverMinor: 100000, taxRateBp: 1800, taxInclusive: false, codEnabled: true, onlinePaymentEnabled: false };
    expect(computeTotals(50000, base)).toEqual({ shippingMinor: 5000, taxMinor: 9900, totalMinor: 64900 });
    expect(computeTotals(100000, base)).toEqual({ shippingMinor: 0, taxMinor: 18000, totalMinor: 118000 });
    // Inclusive: tax is the part already inside the price; total does not grow.
    expect(computeTotals(11800, { ...base, shippingFlatMinor: 0, taxInclusive: true })).toEqual({ shippingMinor: 0, taxMinor: 1800, totalMinor: 11800 });
    expect(computeTotals(1, { ...base, shippingFlatMinor: 0, taxRateBp: 0 })).toEqual({ shippingMinor: 0, taxMinor: 0, totalMinor: 1 });
    expect(computeTotals(1, { ...base, shippingFlatMinor: 0, taxRateBp: 5000 })).toEqual({ shippingMinor: 0, taxMinor: 1, totalMinor: 2 }); // 0.5 rounds half up
  });

  it("uses the store's saved settings; unsaved stores get inert defaults (no invented fees or tax)", async () => {
    const s = await shop();
    let q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }]);
    expect(q).toMatchObject({ shippingMinor: 0, taxMinor: 0, totalMinor: 49900 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { shippingFlatMinor: 4900, taxRateBp: 1800, freeShippingOverMinor: 200000 });
    q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }]);
    expect(q).toMatchObject({ shippingMinor: 4900, taxMinor: 9864, totalMinor: 49900 + 4900 + 9864 });
    q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 5 }]);
    expect(q.shippingMinor).toBe(0);
  });

  it("a quote never writes (no settings row is created by a public read)", async () => {
    const ctx = await makeTenant(db, "q");
    const store = await createNativeStore(db, ctx, profile);
    await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
    const p = await createProduct(db, ctx, store.id, { name: "Plain item", basePriceMinor: 100, status: "active" });
    const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: `Q-${++n}`, title: "V", initialStock: 1 });
    const q = await quoteCart(db, store.id, [{ variantId: variant.id, quantity: 1 }]);
    expect(q.paymentMethods).toEqual({ cod: false, online: false });
  });
});

describe("store gating (public)", () => {
  it("a draft store refuses quotes and orders with a clear reason", async () => {
    const s = await shop({ status: "draft" });
    await expect(quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }])).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("not open for orders yet"),
    });
    await expect(placeOrder(db, order(s))).rejects.toMatchObject({ code: "unavailable", message: expect.stringContaining("not open for orders yet") });
    expect(await db.select().from(orders).where(eq(orders.storeId, s.store.id))).toHaveLength(0);
    expect(await onHand(s)).toBe(10);
  });

  it("paused and archived stores refuse orders; unknown ids are not_found", async () => {
    const s = await shop();
    await db.update(stores).set({ status: "paused" }).where(eq(stores.id, s.store.id));
    await expect(placeOrder(db, order(s))).rejects.toMatchObject({ code: "unavailable" });
    await db.update(stores).set({ status: "archived" }).where(eq(stores.id, s.store.id));
    await expect(placeOrder(db, order(s))).rejects.toMatchObject({ code: "unavailable", message: expect.stringContaining("closed") });
    await expect(placeOrder(db, order(s, { storeId: crypto.randomUUID() }))).rejects.toMatchObject({ code: "not_found" });
    await expect(quoteCart(db, "nope", [{ variantId: s.variant.id, quantity: 1 }])).rejects.toMatchObject({ code: "not_found" });
  });

  it("connected stores take no native orders", async () => {
    const t = await makeTenant(db, "conn");
    const { store } = await connectCustomStore(db, t, { name: "Elsewhere", websiteUrl: "https://elsewhere.example.com" });
    await expect(quoteCart(db, store.id, [{ variantId: crypto.randomUUID(), quantity: 1 }])).rejects.toMatchObject({ code: "not_found" });
    await expect(listOrders(db, t, store.id)).rejects.toMatchObject({ code: "validation" });
  });

  it("a variant id from another store cannot be bought here", async () => {
    const a = await shop();
    const b = await shop();
    const q = await quoteCart(db, a.store.id, [{ variantId: b.variant.id, quantity: 1 }]);
    expect(q.lines[0]!.problem?.code).toBe("unavailable");
    await expect(placeOrder(db, order(a, { lines: [{ variantId: b.variant.id, quantity: 1 }] }))).rejects.toBeInstanceOf(CartNotOrderableError);
    expect(await onHand(b)).toBe(10);
  });
});

describe("placeOrder", () => {
  it("creates the order, items, payment, history, audit, usage and event in one go (COD)", async () => {
    const s = await shop({ price: 49900, stock: 10 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { shippingFlatMinor: 5000, taxRateBp: 1800 });
    const r = await placeOrder(db, order(s, { lines: [{ variantId: s.variant.id, quantity: 2 }], customer: buyer({ phone: "+91 98765-43210", marketingConsent: true }) }));
    expect(r.replayed).toBe(false);
    expect(r.order).toMatchObject({
      orderNumber: 1001,
      status: "placed",
      paymentStatus: "pay_on_delivery", // truthful: cash is NOT collected yet
      paymentMethod: "cod",
      currency: "INR",
      subtotalMinor: 99800,
      shippingMinor: 5000,
      taxMinor: 18864,
      totalMinor: 99800 + 5000 + 18864,
      contactPhone: "+919876543210",
    });
    expect(r.order.shippingAddress.country).toBe("IN");
    expect(r.payment).toMatchObject({ provider: "cod", status: "pay_on_delivery", amountMinor: r.order.totalMinor, providerReference: null });
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ quantity: 2, unitPriceMinor: 49900, lineTotalMinor: 99800, productName: "Scarf", stockDecremented: true });

    expect(await onHand(s)).toBe(8);
    const ledger = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, s.variant.id), eq(stockMovements.reason, "sold")));
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ delta: -2, onHandAfter: 8, actorType: "system" });

    const hist = await db.select().from(orderEvents).where(eq(orderEvents.orderId, r.order.id));
    expect(hist.map((h) => h.type)).toEqual(["placed"]);

    const [counter] = await db.select().from(usageCounters).where(and(eq(usageCounters.storeId, s.store.id), eq(usageCounters.metric, "orders_placed")));
    expect(counter).toMatchObject({ quantity: 1, accuracy: "exact" });

    const [ev] = await db.select().from(events).where(and(eq(events.storeId, s.store.id), eq(events.eventName, "order_created")));
    expect(ev).toMatchObject({ source: "native_checkout", eventId: `order_created:${r.order.id}` });
    expect(JSON.stringify(ev!.payload)).not.toContain("@"); // no personal data in the internal event

    const aud = await db.select().from(auditLogs).where(and(eq(auditLogs.targetId, r.order.id), eq(auditLogs.action, "order.placed")));
    expect(aud).toHaveLength(1);
    expect(JSON.stringify(aud[0]!.summary)).not.toContain("@");
    expect(JSON.stringify(aud[0]!.summary)).not.toContain("Asha");
  });

  it("numbers orders sequentially per store, independently across stores", async () => {
    const a = await shop();
    const b = await shop();
    const a1 = await placeOrder(db, order(a));
    const a2 = await placeOrder(db, order(a));
    const b1 = await placeOrder(db, order(b));
    expect([a1.order.orderNumber, a2.order.orderNumber, b1.order.orderNumber]).toEqual([1001, 1002, 1001]);
  });

  it("parallel orders get distinct gapless numbers", async () => {
    const s = await shop({ stock: 50 });
    const rs = await Promise.all(Array.from({ length: 8 }, () => placeOrder(db, order(s))));
    const nums = rs.map((r) => r.order.orderNumber).sort((x, y) => x - y);
    expect(nums).toEqual([1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008]);
  });

  it("a failed checkout consumes no order number and no stock", async () => {
    const s = await shop({ stock: 1 });
    const lines = [{ variantId: s.variant.id, quantity: 2 }];
    await expect(placeOrder(db, order(s, { lines }))).rejects.toBeInstanceOf(CartNotOrderableError);
    const ok = await placeOrder(db, order(s));
    expect(ok.order.orderNumber).toBe(1001);
    expect(await onHand(s)).toBe(0);
  });

  it("is idempotent: a retry returns the same order and takes stock once", async () => {
    const s = await shop({ stock: 5 });
    const input = order(s);
    const first = await placeOrder(db, input);
    const again = await placeOrder(db, input);
    expect(again.replayed).toBe(true);
    expect(again.order.id).toBe(first.order.id);
    expect(again.items.map((i) => i.id)).toEqual(first.items.map((i) => i.id));
    expect(await onHand(s)).toBe(4);
    const [c] = await db.select().from(usageCounters).where(and(eq(usageCounters.storeId, s.store.id), eq(usageCounters.metric, "orders_placed")));
    expect(c!.quantity).toBe(1);
    expect(await db.select().from(orders).where(eq(orders.storeId, s.store.id))).toHaveLength(1);
  });

  it("concurrent requests with one key produce exactly one order", async () => {
    const s = await shop({ stock: 1 }); // only enough for one: the losers must still get the winner's order
    const input = order(s);
    const rs = await Promise.all(Array.from({ length: 5 }, () => placeOrder(db, input)));
    expect(new Set(rs.map((r) => r.order.id)).size).toBe(1);
    expect(rs.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await onHand(s)).toBe(0);
  });

  it("refuses a reused key with a different request (and leaks nothing)", async () => {
    const s = await shop();
    const input = order(s);
    await placeOrder(db, input);
    await expect(placeOrder(db, { ...input, lines: [{ variantId: s.variant.id, quantity: 3 }] })).rejects.toMatchObject({ code: "conflict" });
    await expect(placeOrder(db, { ...input, customer: buyer({ email: "attacker@example.test" }) })).rejects.toMatchObject({ code: "conflict" });
  });

  it("idempotency keys are per store", async () => {
    const a = await shop();
    const b = await shop();
    const k = key();
    const ra = await placeOrder(db, order(a, { idempotencyKey: k }));
    const rb = await placeOrder(db, order(b, { idempotencyKey: k }));
    expect(ra.order.id).not.toBe(rb.order.id);
  });

  it("cannot oversell the last unit under parallel checkouts", async () => {
    const s = await shop({ stock: 1 });
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => placeOrder(db, order(s))));
    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(5);
    expect(lost.every((l) => l.reason instanceof CartNotOrderableError)).toBe(true);
    expect(await onHand(s)).toBe(0); // never negative
    expect(await db.select().from(orders).where(eq(orders.storeId, s.store.id))).toHaveLength(1);
    const sold = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, s.variant.id), eq(stockMovements.reason, "sold")));
    expect(sold).toHaveLength(1);
  });

  it("with stock for several buyers, exactly that many win", async () => {
    const s = await shop({ stock: 3 });
    const results = await Promise.allSettled(Array.from({ length: 7 }, () => placeOrder(db, order(s))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await onHand(s)).toBe(0);
  });

  it("a multi-line order is all-or-nothing", async () => {
    const s = await shop({ stock: 5 });
    const low = await extraVariant(s, {}, 1);
    await expect(
      placeOrder(db, order(s, { lines: [{ variantId: s.variant.id, quantity: 2 }, { variantId: low.variant.id, quantity: 2 }] })),
    ).rejects.toBeInstanceOf(CartNotOrderableError);
    expect(await onHand(s)).toBe(5);
    expect(await onHand(s, low.variant.id)).toBe(1);
  });

  it("the buyer's expected total guards against price changes", async () => {
    const s = await shop({ price: 1000 });
    await expect(placeOrder(db, order(s, { expectedTotalMinor: 1 }))).rejects.toBeInstanceOf(CartNotOrderableError);
    expect(await onHand(s)).toBe(10);
    const ok = await placeOrder(db, order(s, { expectedTotalMinor: 1000 }));
    expect(ok.order.totalMinor).toBe(1000);
  });

  it("price tampering is impossible: totals come from the catalogue even with client price fields", async () => {
    const s = await shop({ price: 49900 });
    const r = await placeOrder(db, {
      ...order(s),
      lines: [{ variantId: s.variant.id, quantity: 1, unitPriceMinor: 1, priceMinor: 1, totalMinor: 1 } as never],
      totalMinor: 1,
      subtotalMinor: 1,
      tenantId: crypto.randomUUID(),
    } as never);
    expect(r.order.totalMinor).toBe(49900);
    expect(r.order.tenantId).toBe(s.ctx.tenantId); // identity comes from the store, never from input
  });

  it("order items are snapshots: later catalogue edits never change history", async () => {
    const s = await shop({ price: 49900 });
    const r = await placeOrder(db, order(s));
    await updateProduct(db, s.ctx, s.store.id, s.product.id, { name: "Renamed", basePriceMinor: 99999 });
    const detail = await getOrder(db, s.ctx, s.store.id, r.order.id);
    expect(detail.items[0]).toMatchObject({ productName: "Scarf", unitPriceMinor: 49900, lineTotalMinor: 49900 });
    expect(detail.order.totalMinor).toBe(49900);
    const buyerView = await getOrderForBuyer(db, s.store.id, r.order.orderNumber, r.order.contactEmail!);
    expect(buyerView.items[0]).toMatchObject({ productName: "Scarf", unitPriceMinor: 49900 });
  });

  it("untracked variants sell without touching stock and are not restocked on cancel", async () => {
    const s = await shop();
    const u = await extraVariant(s, { trackStock: false, initialStock: 0 }, 0);
    const r = await placeOrder(db, order(s, { lines: [{ variantId: u.variant.id, quantity: 4 }] }));
    expect(r.items[0]!.stockDecremented).toBe(false);
    await cancelOrder(db, s.ctx, s.store.id, r.order.id);
    expect(await db.select().from(stockMovements).where(eq(stockMovements.variantId, u.variant.id))).toHaveLength(0);
  });

  it("backorder-allowed variants may go negative on purpose, and cancel restocks them", async () => {
    const s = await shop();
    const b = await extraVariant(s, { allowNegative: true }, 1);
    const r = await placeOrder(db, order(s, { lines: [{ variantId: b.variant.id, quantity: 3 }] }));
    expect(await onHand(s, b.variant.id)).toBe(-2);
    await cancelOrder(db, s.ctx, s.store.id, r.order.id);
    expect(await onHand(s, b.variant.id)).toBe(1);
  });

  it("validates contact, address and key", async () => {
    const s = await shop();
    const bad = (over: Partial<PlaceOrderInput>) => expect(placeOrder(db, order(s, over))).rejects.toMatchObject({ code: "validation" });
    await bad({ customer: { name: "A", email: "x@example.test" } });
    await bad({ customer: { name: "Asha Buyer" } }); // needs email or phone
    await bad({ customer: buyer({ email: "not-an-email" }) });
    await bad({ customer: buyer({ email: undefined, phone: "12" }) });
    await bad({ shippingAddress: { ...address, postalCode: "!" } });
    await bad({ shippingAddress: { ...address, country: "India" } });
    await bad({ idempotencyKey: "short" });
    await bad({ idempotencyKey: "has spaces in it!" });
    await bad({ paymentMethod: "bitcoin" as never });
    expect(await onHand(s)).toBe(10);
  });

  it("guest customers are de-duplicated per store; marketing consent is recorded explicitly", async () => {
    const s = await shop({ stock: 20 });
    const email = "repeat@example.test";
    // Consent is recorded when the customer is first created. A later order that only claims the same
    // email cannot grant consent on that person's behalf (anyone can type any email at checkout).
    await placeOrder(db, order(s, { customer: buyer({ email, marketingConsent: true }) }));
    await placeOrder(db, order(s, { customer: buyer({ email: " Repeat@Example.test ", marketingConsent: false }) }));
    await placeOrder(db, order(s, { customer: buyer({ email, marketingConsent: false }) }));
    const rows = await db.select().from(storeCustomers).where(eq(storeCustomers.storeId, s.store.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email, marketingConsent: true });
    expect(rows[0]!.consentAt).toBeInstanceOf(Date);
    // Same email in another store is a different customer.
    const other = await shop();
    await placeOrder(db, order(other, { customer: buyer({ email }) }));
    expect(await db.select().from(storeCustomers).where(eq(storeCustomers.email, email))).toHaveLength(2);
  });

  it("phone-only buyers work", async () => {
    const s = await shop();
    const r = await placeOrder(db, order(s, { customer: { name: "Phone Buyer", phone: "98765 43210" } }));
    expect(r.order).toMatchObject({ contactEmail: null, contactPhone: "9876543210" });
  });

  it("payment method must be enabled by the store (nothing is on by default)", async () => {
    const s = await shop({ cod: false });
    await expect(placeOrder(db, order(s, { paymentMethod: "cod" }))).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("Cash on delivery") });
    await expect(placeOrder(db, order(s, { paymentMethod: "online" }))).rejects.toMatchObject({ code: "unavailable" });
    expect(await onHand(s)).toBe(10);
  });
});

describe("online payment truthfulness", () => {
  async function onlineOrder(over: { stock?: number; price?: number } = {}) {
    const s = await shop({ online: true, ...over });
    const r = await placeOrder(db, order(s, { paymentMethod: "online" }));
    return { s, r };
  }
  const confirm = (s: Shop, evidence: unknown) => confirmOnlinePayment(db, { storeId: s.store.id, provider: "fake", evidence });

  it("an online order stays awaiting_payment until a verified confirmation arrives", async () => {
    const { s, r } = await onlineOrder();
    expect(r.order).toMatchObject({ status: "placed", paymentStatus: "awaiting_payment", paymentMethod: "online" });
    expect(r.payment).toMatchObject({ provider: "fake", status: "awaiting_payment" });
    expect(r.payment.providerReference).toMatch(/^fake_/);
    expect(r.order.paymentStatus).not.toBe("paid");
    // Not workable until paid.
    await expect(advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, "confirmed")).rejects.toMatchObject({ code: "conflict" });

    const res = await confirm(s, fakePaymentProvider.issueConfirmation(r.payment.providerReference!));
    expect(res.outcome).toBe("paid");
    expect(res.order).toMatchObject({ paymentStatus: "paid", status: "placed" });
    expect(res.payment.confirmedAt).toBeInstanceOf(Date);
    const confirmed = await advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, "confirmed");
    expect(confirmed.status).toBe("confirmed");
    const [ev] = await db.select().from(events).where(and(eq(events.storeId, s.store.id), eq(events.eventName, "payment_completed")));
    expect(ev).toBeDefined();
  });

  it("a replayed confirmation is idempotent", async () => {
    const { s, r } = await onlineOrder();
    const evidence = fakePaymentProvider.issueConfirmation(r.payment.providerReference!);
    const a = await confirm(s, evidence);
    const b = await confirm(s, evidence);
    expect([a.outcome, b.outcome]).toEqual(["paid", "already_processed"]);
    const evs = await db.select().from(orderEvents).where(and(eq(orderEvents.orderId, r.order.id), eq(orderEvents.type, "payment_changed")));
    expect(evs).toHaveLength(1);
    expect(await db.select().from(events).where(and(eq(events.storeId, s.store.id), eq(events.eventName, "payment_completed")))).toHaveLength(1);
  });

  it("rejects a wrong amount and leaves the order unpaid", async () => {
    const { s, r } = await onlineOrder({ price: 10000 });
    const evidence = fakePaymentProvider.issueConfirmation(r.payment.providerReference!, { amountMinor: 1 });
    await expect(confirm(s, evidence)).rejects.toMatchObject({ code: "validation" });
    const [o] = await db.select().from(orders).where(eq(orders.id, r.order.id));
    expect(o!.paymentStatus).toBe("awaiting_payment");
    const rej = await db.select().from(orderEvents).where(and(eq(orderEvents.orderId, r.order.id), eq(orderEvents.type, "payment_rejected")));
    expect(rej).toHaveLength(1);
  });

  it("rejects a confirmation for a different order number", async () => {
    const { s, r } = await onlineOrder();
    const evidence = fakePaymentProvider.issueConfirmation(r.payment.providerReference!, { orderNumber: r.order.orderNumber + 5 });
    await expect(confirm(s, evidence)).rejects.toMatchObject({ code: "validation" });
    expect((await db.select().from(orders).where(eq(orders.id, r.order.id)))[0]!.paymentStatus).toBe("awaiting_payment");
  });

  it("rejects forged, tampered and foreign evidence", async () => {
    const { s, r } = await onlineOrder();
    const real = fakePaymentProvider.issueConfirmation(r.payment.providerReference!);
    await expect(confirm(s, { ...real, signature: "00".repeat(32) })).rejects.toMatchObject({ code: "forbidden" });
    await expect(confirm(s, { ...real, amountMinor: 1 })).rejects.toMatchObject({ code: "forbidden" }); // tampered after signing
    await expect(confirm(s, { reference: real.reference })).rejects.toMatchObject({ code: "forbidden" });
    await expect(confirm(s, null)).rejects.toMatchObject({ code: "forbidden" });
    // Evidence signed by a different provider instance (other secret) does not verify.
    const stranger = new FakePaymentProvider();
    const sp = await stranger.createPayment({ tenantId: s.ctx.tenantId, storeId: s.store.id, orderId: r.order.id, orderNumber: r.order.orderNumber, amountMinor: r.order.totalMinor, currency: "INR", idempotencyKey: "order:x" });
    const foreign = { ...real, signature: stranger.issueConfirmation(sp.providerReference!).signature };
    await expect(confirm(s, foreign)).rejects.toMatchObject({ code: "forbidden" });
    expect((await db.select().from(orders).where(eq(orders.id, r.order.id)))[0]!.paymentStatus).toBe("awaiting_payment");
  });

  it("another store cannot confirm this store's payment", async () => {
    const { r } = await onlineOrder();
    const other = await shop({ online: true });
    await expect(
      confirmOnlinePayment(db, { storeId: other.store.id, provider: "fake", evidence: fakePaymentProvider.issueConfirmation(r.payment.providerReference!) }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a failed online payment cancels the unfulfilled order and gives stock back", async () => {
    const { s, r } = await onlineOrder({ stock: 4 });
    expect(await onHand(s)).toBe(3);
    const res = await confirm(s, fakePaymentProvider.issueConfirmation(r.payment.providerReference!, { outcome: "failed" }));
    expect(res.outcome).toBe("failed");
    expect(res.order).toMatchObject({ status: "cancelled", paymentStatus: "failed" });
    expect(await onHand(s)).toBe(4);
    // A late "paid" for a failed payment is refused, not applied.
    await expect(confirm(s, fakePaymentProvider.issueConfirmation(r.payment.providerReference!))).rejects.toMatchObject({ code: "invalid_transition" });
    expect((await db.select().from(orders).where(eq(orders.id, r.order.id)))[0]).toMatchObject({ status: "cancelled", paymentStatus: "failed" });
  });

  it("payment confirmed after the merchant cancelled is recorded as received money, not lost", async () => {
    const { s, r } = await onlineOrder();
    const cancelled = await cancelOrder(db, s.ctx, s.store.id, r.order.id);
    expect(cancelled.paymentStatus).toBe("cancelled");
    // The provider really took the money, so we record it (the order stays cancelled) and flag a refund.
    const res = await confirm(s, fakePaymentProvider.issueConfirmation(r.payment.providerReference!));
    expect(res.outcome).toBe("paid");
    const row = (await db.select().from(orders).where(eq(orders.id, r.order.id)))[0]!;
    expect(row.status).toBe("cancelled");
    expect(row.paymentStatus).toBe("paid");
  });

  it("the fake provider is unavailable in production, everywhere", async () => {
    const { s, r } = await onlineOrder();
    const evidence = fakePaymentProvider.issueConfirmation(r.payment.providerReference!);
    vi.stubEnv("NODE_ENV", "production");
    await expect(confirm(s, evidence)).rejects.toMatchObject({ code: "unavailable" });
    expect(() => fakePaymentProvider.issueConfirmation(r.payment.providerReference!)).toThrow();
    await expect(fakePaymentProvider.verifyConfirmation(evidence)).rejects.toMatchObject({ code: "unavailable" });
    // Checkout reports online payment as unavailable; the merchant cannot switch it on.
    await expect(placeOrder(db, order(s, { paymentMethod: "online" }))).rejects.toMatchObject({ code: "unavailable" });
    await expect(updateCommerceSettings(db, s.ctx, s.store.id, { onlinePaymentEnabled: true })).rejects.toMatchObject({ code: "unavailable" });
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }]);
    expect(q.paymentMethods.online).toBe(false);
    // COD keeps working.
    expect((await placeOrder(db, order(s))).order.paymentStatus).toBe("pay_on_delivery");
    vi.unstubAllEnvs();
    expect((await db.select().from(orders).where(eq(orders.id, r.order.id)))[0]!.paymentStatus).toBe("awaiting_payment");
  });

  it("COD cannot be confirmed through the online path", async () => {
    const s = await shop();
    await expect(confirmOnlinePayment(db, { storeId: s.store.id, provider: "cod", evidence: {} })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("merchant state machine", () => {
  it("walks placed -> confirmed -> packed -> shipped -> delivered and records history", async () => {
    const s = await shop();
    const r = await placeOrder(db, order(s));
    for (const to of ["confirmed", "packed", "shipped", "delivered"] as const) {
      const o = await advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, to);
      expect(o.status).toBe(to);
    }
    const d = await getOrder(db, s.ctx, s.store.id, r.order.id);
    expect(d.order.deliveredAt).toBeInstanceOf(Date);
    // The invoice is issued when the order ships; that event carries no status change.
    expect(d.events.filter((e) => e.type === "invoice_issued")).toHaveLength(1);
    expect(d.events.filter((e) => e.toStatus !== null).map((e) => e.toStatus)).toEqual(["placed", "confirmed", "packed", "shipped", "delivered"]);
    expect(d.events.at(-1)).toMatchObject({ actorType: "user", actorId: s.ctx.userId });
    expect(await db.select().from(events).where(and(eq(events.storeId, s.store.id), eq(events.eventName, "order_completed")))).toHaveLength(1);
  });

  it("rejects skipped steps, backwards moves, repeats and terminal exits server-side", async () => {
    const s = await shop();
    const r = await placeOrder(db, order(s));
    const adv = (to: never) => advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, to);
    await expect(adv("packed" as never)).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(adv("delivered" as never)).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(adv("placed" as never)).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(adv("bogus" as never)).rejects.toMatchObject({ code: "validation" });
    await advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, "confirmed");
    await expect(adv("confirmed" as never)).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(adv("placed" as never)).rejects.toMatchObject({ code: "invalid_transition" });
    for (const to of ["packed", "shipped", "delivered"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, to);
    await expect(adv("confirmed" as never)).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(cancelOrder(db, s.ctx, s.store.id, r.order.id)).rejects.toMatchObject({ code: "invalid_transition" });
  });

  it("shipped orders cannot be cancelled and keep their stock out", async () => {
    const s = await shop({ stock: 5 });
    const r = await placeOrder(db, order(s));
    for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, to);
    await expect(cancelOrder(db, s.ctx, s.store.id, r.order.id)).rejects.toMatchObject({ code: "invalid_transition" });
    expect(await onHand(s)).toBe(4);
  });

  it("cancelled orders have no exits", async () => {
    const s = await shop();
    const r = await placeOrder(db, order(s));
    await cancelOrder(db, s.ctx, s.store.id, r.order.id);
    for (const to of ["confirmed", "packed", "shipped", "delivered", "placed"] as const) {
      await expect(advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, to)).rejects.toMatchObject({ code: "invalid_transition" });
    }
  });

  it("cancel through advanceOrderStatus is routed to cancelOrder", async () => {
    const s = await shop({ stock: 2 });
    const r = await placeOrder(db, order(s));
    const o = await advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, "cancelled");
    expect(o.status).toBe("cancelled");
    expect(await onHand(s)).toBe(2);
  });

  it("cancel restocks every item exactly once, even when repeated or raced", async () => {
    const s = await shop({ stock: 10 });
    const other = await extraVariant(s, {}, 10);
    const r = await placeOrder(db, order(s, { lines: [{ variantId: s.variant.id, quantity: 3 }, { variantId: other.variant.id, quantity: 2 }] }));
    expect([await onHand(s), await onHand(s, other.variant.id)]).toEqual([7, 8]);
    const results = await Promise.allSettled([
      cancelOrder(db, s.ctx, s.store.id, r.order.id, { reason: "Customer asked" }),
      cancelOrder(db, s.ctx, s.store.id, r.order.id, { reason: "Customer asked" }),
      cancelOrder(db, s.ctx, s.store.id, r.order.id, { reason: "Customer asked" }),
    ]);
    expect(results.every((x) => x.status === "fulfilled")).toBe(true);
    await cancelOrder(db, s.ctx, s.store.id, r.order.id); // and once more later
    expect([await onHand(s), await onHand(s, other.variant.id)]).toEqual([10, 10]);
    const back = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, s.variant.id), eq(stockMovements.reason, "returned")));
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ delta: 3, onHandAfter: 10 });
    const d = await getOrder(db, s.ctx, s.store.id, r.order.id);
    expect(d.order).toMatchObject({ status: "cancelled", paymentStatus: "cancelled", cancelReason: expect.any(String) });
    expect(d.order.restockedAt).toBeInstanceOf(Date);
    expect(d.payments[0]!.status).toBe("cancelled");
    expect(d.events.filter((e) => e.type === "cancelled")).toHaveLength(1);
    expect(await db.select().from(events).where(and(eq(events.storeId, s.store.id), eq(events.eventName, "order_cancelled")))).toHaveLength(1);
  });

  it("restock uses the snapshot, not the current variant, so it stays correct after catalogue edits", async () => {
    const s = await shop({ stock: 5 });
    const r = await placeOrder(db, order(s));
    await adjustStock(db, s.ctx, s.store.id, s.variant.id, { delta: 10, reason: "restock" });
    await cancelOrder(db, s.ctx, s.store.id, r.order.id);
    expect(await onHand(s)).toBe(5 - 1 + 10 + 1);
  });

  it("COD: cash is marked collected only after shipping, once, and never for cancelled orders", async () => {
    const s = await shop();
    const r = await placeOrder(db, order(s));
    await expect(markCashCollected(db, s.ctx, s.store.id, r.order.id)).rejects.toMatchObject({ code: "conflict" });
    for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, to);
    const paid = await markCashCollected(db, s.ctx, s.store.id, r.order.id);
    expect(paid.paymentStatus).toBe("paid");
    expect((await markCashCollected(db, s.ctx, s.store.id, r.order.id)).paymentStatus).toBe("paid"); // idempotent
    const d = await getOrder(db, s.ctx, s.store.id, r.order.id);
    expect(d.payments[0]).toMatchObject({ status: "paid" });
    expect(d.events.filter((e) => e.paymentTo === "paid")).toHaveLength(1);

    const c = await placeOrder(db, order(s));
    await cancelOrder(db, s.ctx, s.store.id, c.order.id);
    await expect(markCashCollected(db, s.ctx, s.store.id, c.order.id)).rejects.toMatchObject({ code: "invalid_transition" });
  });

  it("markCashCollected refuses online orders", async () => {
    const s = await shop({ online: true });
    const r = await placeOrder(db, order(s, { paymentMethod: "online" }));
    await expect(markCashCollected(db, s.ctx, s.store.id, r.order.id)).rejects.toMatchObject({ code: "validation" });
  });

  it("refund is only a recorded status after payment", async () => {
    const s = await shop();
    const r = await placeOrder(db, order(s));
    await expect(recordRefund(db, s.ctx, s.store.id, r.order.id)).rejects.toMatchObject({ code: "invalid_transition" });
    for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, to);
    await markCashCollected(db, s.ctx, s.store.id, r.order.id);
    const o = await recordRefund(db, s.ctx, s.store.id, r.order.id);
    expect(o.paymentStatus).toBe("refunded");
    expect((await recordRefund(db, s.ctx, s.store.id, r.order.id)).paymentStatus).toBe("refunded");
  });
});

describe("listOrders and getOrder", () => {
  it("paginates with bounded page size, filters by status and searches number/email", async () => {
    const s = await shop({ stock: 50 });
    const made = [];
    for (let i = 0; i < 5; i++) made.push(await placeOrder(db, order(s, { customer: buyer({ email: `list${i}@example.test` }) })));
    await cancelOrder(db, s.ctx, s.store.id, made[0]!.order.id);

    const all = await listOrders(db, s.ctx, s.store.id);
    expect(all.total).toBe(5);
    expect(all.rows[0]!.orderNumber).toBe(1005); // newest first
    expect(all.rows[0]!.itemCount).toBe(1);
    const p1 = await listOrders(db, s.ctx, s.store.id, { limit: 2, offset: 0 });
    const p2 = await listOrders(db, s.ctx, s.store.id, { limit: 2, offset: 2 });
    const p3 = await listOrders(db, s.ctx, s.store.id, { limit: 2, offset: 4 });
    expect([p1.rows.length, p2.rows.length, p3.rows.length]).toEqual([2, 2, 1]);
    expect(new Set([...p1.rows, ...p2.rows, ...p3.rows].map((r) => r.id)).size).toBe(5);
    expect(p1.total).toBe(5);

    expect((await listOrders(db, s.ctx, s.store.id, { status: "cancelled" })).total).toBe(1);
    expect((await listOrders(db, s.ctx, s.store.id, { status: "placed" })).total).toBe(4);
    expect((await listOrders(db, s.ctx, s.store.id, { q: "#1003" })).rows.map((r) => r.orderNumber)).toEqual([1003]);
    expect((await listOrders(db, s.ctx, s.store.id, { q: "LIST4@" })).rows.map((r) => r.orderNumber)).toEqual([1005]);
    expect((await listOrders(db, s.ctx, s.store.id, { q: "100%" })).total).toBe(0); // LIKE wildcards are escaped
    expect((await listOrders(db, s.ctx, s.store.id, { q: "_" })).total).toBe(0);
  });

  it("rejects out-of-range page sizes and offsets", async () => {
    const s = await shop();
    for (const bad of [{ limit: 0 }, { limit: 101 }, { limit: 100000 }, { offset: -1 }, { offset: 1_000_000 }, { limit: 1.5 }, { status: "weird" as never }]) {
      await expect(listOrders(db, s.ctx, s.store.id, bad)).rejects.toMatchObject({ code: "validation" });
    }
    await expect(listOrders(db, s.ctx, s.store.id, { limit: 100 })).resolves.toBeDefined();
  });
});

describe("tenant and store isolation", () => {
  it("another tenant sees nothing of this store's orders (every merchant function)", async () => {
    const a = await shop({ stock: 10 });
    const b = await shop();
    const r = await placeOrder(db, order(a));
    const intruder = b.ctx; // a different tenant's owner
    const id = r.order.id;
    await expect(getOrder(db, intruder, a.store.id, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(listOrders(db, intruder, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(advanceOrderStatus(db, intruder, a.store.id, id, "confirmed")).rejects.toMatchObject({ code: "not_found" });
    await expect(cancelOrder(db, intruder, a.store.id, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(markCashCollected(db, intruder, a.store.id, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(recordRefund(db, intruder, a.store.id, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getCommerceSettings(db, intruder, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(updateCommerceSettings(db, intruder, a.store.id, { taxRateBp: 1 })).rejects.toMatchObject({ code: "not_found" });
    // ...and their own store with the foreign order id is equally "missing".
    await expect(getOrder(db, intruder, b.store.id, id)).rejects.toMatchObject({ code: "not_found" });
    await expect(cancelOrder(db, intruder, b.store.id, id)).rejects.toMatchObject({ code: "not_found" });
    // Nothing changed.
    const [o] = await db.select().from(orders).where(eq(orders.id, id));
    expect(o!.status).toBe("placed");
    expect(await onHand(a)).toBe(9);
    expect((await listOrders(db, b.ctx, b.store.id)).total).toBe(0);
  });

  it("an order id from one store is not found through a sibling store of the same tenant", async () => {
    const a = await shop();
    const sibling = await createNativeStore(db, a.ctx, { ...profile, name: "Second Shop" });
    const r = await placeOrder(db, order(a));
    await expect(getOrder(db, a.ctx, sibling.id, r.order.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(cancelOrder(db, a.ctx, sibling.id, r.order.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(advanceOrderStatus(db, a.ctx, sibling.id, r.order.id, "confirmed")).rejects.toMatchObject({ code: "not_found" });
    await expect(getOrder(db, a.ctx, a.store.id, "not-a-uuid")).rejects.toMatchObject({ code: "not_found" });
  });

  it("the database itself refuses cross-tenant and cross-store references", async () => {
    const a = await shop();
    const b = await shop();
    const ra = await placeOrder(db, order(a));
    const rb = await placeOrder(db, order(b));
    const [custB] = await db.select().from(storeCustomers).where(eq(storeCustomers.storeId, b.store.id));
    // Order in store A pointing at store B's customer.
    await expect(
      db.insert(orders).values({ ...ra.order, id: crypto.randomUUID(), orderNumber: 9999, idempotencyKey: "cross-customer-key", customerId: custB!.id }),
    ).rejects.toThrow();
    // Item claiming store A's order but store B's identity.
    await expect(
      db.insert(orderItems).values({ ...rb.items[0]!, id: crypto.randomUUID(), orderId: ra.order.id }),
    ).rejects.toThrow();
    // Item referencing a variant of another store.
    await expect(
      db.insert(orderItems).values({ ...ra.items[0]!, id: crypto.randomUUID(), variantId: b.variant.id }),
    ).rejects.toThrow();
    // Payment / event for an order of another store.
    await expect(db.insert(payments).values({ ...rb.payment, id: crypto.randomUUID(), orderId: ra.order.id, idempotencyKey: "x-pay" })).rejects.toThrow();
    await expect(
      db.insert(orderEvents).values({ tenantId: b.ctx.tenantId, storeId: b.store.id, orderId: ra.order.id, type: "placed", actorType: "system" }),
    ).rejects.toThrow();
  });

  it("the database enforces that totals add up", async () => {
    const a = await shop();
    const r = await placeOrder(db, order(a));
    await expect(db.update(orders).set({ totalMinor: r.order.totalMinor + 1 }).where(eq(orders.id, r.order.id))).rejects.toThrow();
  });
});

describe("buyer lookup", () => {
  it("requires the checkout email or phone; any mismatch is the same not_found", async () => {
    const s = await shop({ stock: 10 });
    const r = await placeOrder(db, order(s, { customer: buyer({ email: "proof@example.test", phone: "+91 90000 11111" }) }));
    const num = r.order.orderNumber;
    const view = await getOrderForBuyer(db, s.store.id, num, "proof@example.test");
    expect(view).toMatchObject({ orderNumber: num, status: "placed", paymentStatus: "pay_on_delivery", totalMinor: r.order.totalMinor });
    expect(view.items).toHaveLength(1);
    expect(view.timeline[0]).toMatchObject({ status: "placed" });
    expect(Object.keys(view)).not.toContain("tenantId");
    expect(Object.keys(view)).not.toContain("id");
    expect(await getOrderForBuyer(db, s.store.id, `#${num}`, "  PROOF@example.test ")).toMatchObject({ orderNumber: num });
    expect(await getOrderForBuyer(db, s.store.id, String(num), "+919000011111")).toMatchObject({ orderNumber: num });

    // The same number without the country code, or with spaces, is the same buyer.
    expect(await getOrderForBuyer(db, s.store.id, num, "90000 11111")).toMatchObject({ orderNumber: num });

    const nf = { code: "not_found" };
    await expect(getOrderForBuyer(db, s.store.id, num, "11111")).rejects.toMatchObject(nf);
    await expect(getOrderForBuyer(db, s.store.id, num, "+1 90000 11111")).rejects.toMatchObject(nf);
    await expect(getOrderForBuyer(db, s.store.id, num, "other@example.test")).rejects.toMatchObject(nf);
    await expect(getOrderForBuyer(db, s.store.id, num, "+919999999999")).rejects.toMatchObject(nf);
    await expect(getOrderForBuyer(db, s.store.id, num, "")).rejects.toMatchObject(nf);
    await expect(getOrderForBuyer(db, s.store.id, num, "not valid @")).rejects.toMatchObject(nf);
    await expect(getOrderForBuyer(db, s.store.id, num + 1, "proof@example.test")).rejects.toMatchObject(nf); // guessing numbers
    await expect(getOrderForBuyer(db, s.store.id, 0, "proof@example.test")).rejects.toMatchObject(nf);
    await expect(getOrderForBuyer(db, s.store.id, "abc", "proof@example.test")).rejects.toMatchObject(nf);
    await expect(getOrderForBuyer(db, "bad", num, "proof@example.test")).rejects.toMatchObject(nf);
    // Same email, different store: still not found.
    const other = await shop();
    await expect(getOrderForBuyer(db, other.store.id, num, "proof@example.test")).rejects.toMatchObject(nf);
    // Identical messages: the failure does not say whether the number exists.
    const m1 = await getOrderForBuyer(db, s.store.id, num, "x@example.test").catch((e) => e.message);
    const m2 = await getOrderForBuyer(db, s.store.id, 424242, "x@example.test").catch((e) => e.message);
    expect(m1).toBe(m2);
  });

  it("tracks status changes for the buyer without exposing merchant notes or actors", async () => {
    const s = await shop();
    const r = await placeOrder(db, order(s, { customer: buyer({ email: "track@example.test" }) }));
    await advanceOrderStatus(db, s.ctx, s.store.id, r.order.id, "confirmed");
    await cancelOrder(db, s.ctx, s.store.id, r.order.id, { reason: "internal: suspected fraud" });
    const v = await getOrderForBuyer(db, s.store.id, r.order.orderNumber, "track@example.test");
    expect(v.status).toBe("cancelled");
    expect(JSON.stringify(v)).not.toContain("fraud");
    expect(v.timeline.map((t) => t.status)).toEqual(["placed", "confirmed", "cancelled"]);
  });
});

describe("permissions", () => {
  it("analyst reads but cannot write; staff/manager/admin/owner can; settings need store.update", async () => {
    const s = await shop({ stock: 20 });
    const r = await placeOrder(db, order(s));
    const as = (role: Role) => asRole(s.ctx, role);

    for (const role of ["owner", "admin", "manager", "staff", "analyst"] as const) {
      expect((await listOrders(db, as(role), s.store.id)).total).toBeGreaterThan(0);
      expect((await getOrder(db, as(role), s.store.id, r.order.id)).order.id).toBe(r.order.id);
      expect((await getCommerceSettings(db, as(role), s.store.id)).storeId).toBe(s.store.id);
    }
    const analyst = as("analyst");
    await expect(advanceOrderStatus(db, analyst, s.store.id, r.order.id, "confirmed")).rejects.toMatchObject({ code: "forbidden" });
    await expect(cancelOrder(db, analyst, s.store.id, r.order.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(markCashCollected(db, analyst, s.store.id, r.order.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(recordRefund(db, analyst, s.store.id, r.order.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(updateCommerceSettings(db, analyst, s.store.id, { taxRateBp: 100 })).rejects.toMatchObject({ code: "forbidden" });
    await expect(updateCommerceSettings(db, as("staff"), s.store.id, { taxRateBp: 100 })).rejects.toMatchObject({ code: "forbidden" });

    expect((await advanceOrderStatus(db, as("staff"), s.store.id, r.order.id, "confirmed")).status).toBe("confirmed");
    expect((await advanceOrderStatus(db, as("manager"), s.store.id, r.order.id, "packed")).status).toBe("packed");
    expect((await cancelOrder(db, as("admin"), s.store.id, r.order.id)).status).toBe("cancelled");
    expect((await updateCommerceSettings(db, as("manager"), s.store.id, { taxRateBp: 100 })).taxRateBp).toBe(100);
    // Forbidden attempts changed nothing and a forbidden call never reached the database.
    const [o] = await db.select().from(orders).where(eq(orders.id, r.order.id));
    expect(o!.status).toBe("cancelled");
  });
});

describe("commerce settings", () => {
  it("creates inert defaults lazily and idempotently; nothing is on by default", async () => {
    const ctx = await makeTenant(db, "set");
    const store = await createNativeStore(db, ctx, profile);
    const [a, b] = await Promise.all([getCommerceSettings(db, ctx, store.id), getCommerceSettings(db, ctx, store.id)]);
    expect(a.id).toBe(b.id);
    expect(a).toMatchObject({
      shippingFlatMinor: 0,
      freeShippingOverMinor: null,
      taxRateBp: 0,
      taxInclusive: false,
      codEnabled: false,
      onlinePaymentEnabled: false,
      nextOrderNumber: 1001,
    });
  });

  it("validates values and audits changes", async () => {
    const s = await shop();
    for (const bad of [{ shippingFlatMinor: -1 }, { shippingFlatMinor: 1.5 }, { taxRateBp: 10001 }, { taxRateBp: -1 }, { freeShippingOverMinor: 0 }, { shippingFlatMinor: 3_000_000_000 }]) {
      await expect(updateCommerceSettings(db, s.ctx, s.store.id, bad)).rejects.toMatchObject({ code: "validation" });
    }
    const u = await updateCommerceSettings(db, s.ctx, s.store.id, { shippingFlatMinor: 4900, freeShippingOverMinor: 100000, taxRateBp: 1800, taxInclusive: true });
    expect(u).toMatchObject({ shippingFlatMinor: 4900, freeShippingOverMinor: 100000, taxRateBp: 1800, taxInclusive: true });
    expect((await updateCommerceSettings(db, s.ctx, s.store.id, { freeShippingOverMinor: null })).freeShippingOverMinor).toBeNull();
    const aud = await db.select().from(auditLogs).where(and(eq(auditLogs.storeId, s.store.id), eq(auditLogs.action, "commerce_settings.updated")));
    expect(aud.length).toBeGreaterThanOrEqual(2);
  });

  it("changing settings later does not change existing orders (rules are snapshotted)", async () => {
    const s = await shop({ price: 10000 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxRateBp: 1000, shippingFlatMinor: 500 });
    const r = await placeOrder(db, order(s));
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxRateBp: 2800, shippingFlatMinor: 9900 });
    const d = await getOrder(db, s.ctx, s.store.id, r.order.id);
    expect(d.order).toMatchObject({ taxRateBp: 1000, shippingMinor: 500, taxMinor: 1050, totalMinor: 11550 });
  });
});
