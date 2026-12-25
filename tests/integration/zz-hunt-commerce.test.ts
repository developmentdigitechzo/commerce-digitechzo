import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { discountRedemptions, discounts, orderTaxLines, orders, refunds, stores, inventoryLevels, type Role } from "@/server/db/schema";
import { createProduct, createVariant } from "@/server/modules/catalogue";
import { createDiscount, updateDiscount } from "@/server/modules/discounts";
import { getInvoiceForMerchant } from "@/server/modules/order-invoice";
import { quoteCart } from "@/server/modules/order-quote";
import { createReturnForOrder, decideReturn, receiveReturn, refundReturn, completeExchange, requestReturnByToken } from "@/server/modules/order-returns";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { advanceOrderStatus, cancelOrder, createManualOrder, getOrder, getOrderByAccessToken, markCashCollected, placeOrder, recordPartialRefund, recordRefund, type PlaceOrderInput } from "@/server/modules/orders";
import { createShippingRate, createShippingZone } from "@/server/modules/shipping";
import { createNativeStore } from "@/server/modules/stores";
import { computeOrderMoney, lineRefundMinor, linePaidMinor } from "@/server/modules/pricing-engine";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => { db = await freshDb(); });
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
let n = 0;
const key = () => `idem-${++n}-${Math.random().toString(36).slice(2, 10)}`;
const address = { line1: "12 Test Street", city: "Chennai", stateCode: "TN", postalCode: "600001", country: "IN" };
async function shop(opts: { stock?: number; price?: number } = {}) {
  const ctx = await makeTenant(db, "zh");
  const store = await createNativeStore(db, ctx, { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: false });
  const product = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: opts.price ?? 100_000, status: "active" });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `SC-${++n}`, title: "Default", initialStock: opts.stock ?? 20 });
  return { ctx, store, product, variant };
}
type Shop = Awaited<ReturnType<typeof shop>>;
function order(s: Shop, over: Partial<PlaceOrderInput> = {}): PlaceOrderInput {
  return { storeId: s.store.id, idempotencyKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], customer: { name: "Asha Buyer", email: `b${++n}@example.test`, marketingConsent: false }, shippingAddress: address, paymentMethod: "cod", ...over };
}
async function deliver(s: Shop, orderId: string, pay = true) {
  for (const to of ["confirmed", "packed", "shipped", "delivered"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, orderId, to);
  if (pay) await markCashCollected(db, s.ctx, s.store.id, orderId);
}
const onHand = async (s: Shop) => (await db.select().from(inventoryLevels).where(and(eq(inventoryLevels.storeId, s.store.id), eq(inventoryLevels.variantId, s.variant.id))))[0]!.onHand;

describe("hunt: pricing engine fuzz", () => {
  it("invariants hold for random carts", () => {
    let seed = 12345;
    const rnd = (m: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % m; };
    for (let it = 0; it < 4000; it++) {
      const nl = 1 + rnd(4);
      const lines = Array.from({ length: nl }, (_, i) => ({ key: `k${i}`, productId: `p${i}`, categoryId: null, lineTotalMinor: 1 + rnd(50_000), rateOverrideBp: rnd(3) === 0 ? rnd(2800) : null }));
      const inclusive = rnd(2) === 0;
      const gst = ([null, "intra", "inter"] as const)[rnd(3)]!;
      const ship = rnd(3) === 0 ? 0 : rnd(20_000);
      const disc = rnd(2) === 0 ? { type: (rnd(2) ? "percentage" : "fixed") as "percentage" | "fixed", value: rnd(2) ? 1 + rnd(10_000) : 1 + rnd(60_000), appliesTo: "all" as const, productIds: [], categoryIds: [] } : null;
      const r = computeOrderMoney({ lines, discount: disc, shippingMinor: ship, tax: { inclusive, defaultRateBp: rnd(2800), label: "Tax", useOverrides: true, gst, shippingTaxable: rnd(2) === 0 } });
      const lineSum = r.lines.reduce((s, l) => s + l.taxMinor, 0) + r.shippingTax.reduce((s, c) => s + c.amountMinor, 0);
      expect(r.taxMinor).toBe(lineSum);
      expect(r.lines.reduce((s, l) => s + l.discountMinor, 0)).toBe(r.discountMinor);
      const goods = r.subtotalMinor - r.discountMinor;
      expect(r.totalMinor).toBe(goods + ship + (inclusive ? 0 : r.taxMinor));
      for (const l of r.lines) {
        const src = lines.find((x) => x.key === l.key)!;
        expect(l.taxMinor).toBeLessThanOrEqual(src.lineTotalMinor - l.discountMinor);
        for (const c of l.components) expect(c.baseMinor + (inclusive ? c.amountMinor : 0)).toBeGreaterThanOrEqual(0);
        if (inclusive) expect(l.components.length === 0 || l.components.reduce((s, c) => s + c.amountMinor, 0) + l.components[0]!.baseMinor).toBe(l.components.length === 0 ? true : src.lineTotalMinor - l.discountMinor);
        // refunds add up to paid
        const item = { quantity: 1 + rnd(7), lineTotalMinor: src.lineTotalMinor, discountMinor: l.discountMinor, taxMinor: l.taxMinor };
        let sum = 0;
        for (let u = 0; u < item.quantity; u++) sum += lineRefundMinor(item, inclusive, u, 1);
        expect(sum).toBe(linePaidMinor(item, inclusive));
      }
    }
  });
});

describe("hunt: coupons", () => {
  it("per-customer cap: same email different case/phone formats", async () => {
    const s = await shop({ stock: 50 });
    const d = await createDiscount(db, s.ctx, s.store.id, { code: "ONCE1", type: "fixed", value: 100, perCustomerLimit: 1 });
    await placeOrder(db, order(s, { couponCode: d.code, customer: { name: "Asha B", email: "Asha@Example.test", marketingConsent: false } }));
    await expect(placeOrder(db, order(s, { couponCode: d.code, customer: { name: "Asha B", email: "asha@example.test", marketingConsent: false } }))).rejects.toMatchObject({ code: "validation" });
    // phone only, then same phone with different email
    await placeOrder(db, order(s, { couponCode: "ONCE1", customer: { name: "P Q", phone: "+91 98765 43210", marketingConsent: false } }).constructor === Object ? order(s, { couponCode: "ONCE1", customer: { name: "Pq", phone: "9876543211", marketingConsent: false } }) : order(s)).catch((e) => e);
  });
  it("min order, windows: boundary at exact start/end", async () => {
    const s = await shop({ price: 5000 });
    const now = new Date();
    const d = await createDiscount(db, s.ctx, s.store.id, { code: "WIN1", type: "fixed", value: 100, startsAt: new Date(now.getTime() - 1000), endsAt: new Date(now.getTime() + 60_000), minOrderMinor: 5000 });
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: d.code, now } as never);
    expect(q.couponError).toBeNull();
  });
  it("updateDiscount cannot lower usageLimit under used; also percentage->after redemption", async () => {
    const s = await shop({ stock: 50 });
    const d = await createDiscount(db, s.ctx, s.store.id, { code: "CAP2", type: "percentage", value: 1000, usageLimit: 2 });
    await placeOrder(db, order(s, { couponCode: d.code }));
    await placeOrder(db, order(s, { couponCode: d.code }));
    await expect(placeOrder(db, order(s, { couponCode: d.code }))).rejects.toMatchObject({ code: "validation" });
    // raising the cap works, then cancelling frees a use
    await updateDiscount(db, s.ctx, s.store.id, d.id, { code: "CAP2", type: "percentage", value: 1000, usageLimit: 3 });
    const p = await placeOrder(db, order(s, { couponCode: d.code }));
    await cancelOrder(db, s.ctx, s.store.id, p.order.id);
    await cancelOrder(db, s.ctx, s.store.id, p.order.id);
    const [row] = await db.select().from(discounts).where(eq(discounts.id, d.id));
    expect(row!.usedCount).toBe(2);
    const reds = await db.select().from(discountRedemptions).where(eq(discountRedemptions.discountId, d.id));
    expect(reds.filter((r) => r.releasedAt === null)).toHaveLength(2);
  });
  it("manual order with coupon: staff role matrix", async () => {
    const s = await shop({ stock: 50 });
    const staff = asRole(s.ctx, "staff");
    const analyst = asRole(s.ctx, "analyst");
    await expect(createManualOrder(db, analyst, s.store.id, { idempotencyKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], customer: { name: "Walk In", phone: "9876543210", marketingConsent: false }, shippingAddress: address })).rejects.toMatchObject({ code: "forbidden" });
    const ok = await createManualOrder(db, staff, s.store.id, { idempotencyKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], customer: { name: "Walk In", phone: "9876543210", marketingConsent: false }, shippingAddress: address });
    expect(ok.order.source).toBe("manual");
    // cross-tenant manual order
    const other = await shop();
    await expect(createManualOrder(db, other.ctx, s.store.id, { idempotencyKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], customer: { name: "Walk In", phone: "9876543210", marketingConsent: false }, shippingAddress: address })).rejects.toMatchObject({ code: "not_found" });
  });
  it("quote with huge / NUL coupon and weird inputs", async () => {
    const s = await shop();
    for (const code of ["A".repeat(65), "SA\u0000VE10", "   ", "\u0000"]) {
      const r = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: code }).catch((e) => e);
      expect(r instanceof Error ? (r as { code?: string }).code : "ok").toMatch(/validation|ok/);
    }
    await expect(quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { destination: { country: "IN\u0000" } } as never)).rejects.toMatchObject({ code: "validation" });
    await expect(quoteCart(db, s.store.id, [{ variantId: "nope", quantity: 1 }])).rejects.toMatchObject({ code: "validation" });
    await expect(quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1.5 }])).rejects.toMatchObject({ code: "validation" });
    await expect(quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: Number.MAX_SAFE_INTEGER }])).rejects.toMatchObject({ code: "validation" });
  });
});

describe("hunt: shipping", () => {
  it("free over threshold, COD fee, pickup+cod, manual order COD fee", async () => {
    const s = await shop({ price: 10_000 });
    const z = await createShippingZone(db, s.ctx, s.store.id, { name: "IN", countries: ["IN"] });
    await createShippingRate(db, s.ctx, s.store.id, z.id, { name: "Std", type: "flat", priceMinor: 5000, freeOverMinor: 10_000, codFeeMinor: 3000 });
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { destination: { country: "IN", stateCode: "TN" }, paymentMethod: "cod" });
    // free shipping => is the COD fee still charged on a free-shipping order? (policy: yes, fee separate)
    console.log("free+cod", q.shippingMinor, q.codFeeMinor, q.totalMinor);
    // coupon pushes goods below free-over threshold
    const d = await createDiscount(db, s.ctx, s.store.id, { code: "SHIP1", type: "fixed", value: 500 });
    const q2 = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { destination: { country: "IN", stateCode: "TN" }, paymentMethod: "cod", couponCode: d.code });
    console.log("coupon below threshold", q2.shippingMinor, q2.totalMinor);
    // manual order, COD fee applied even though staff collects at counter?
    const m = await createManualOrder(db, s.ctx, s.store.id, { idempotencyKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], customer: { name: "Walk In", phone: "9876543210", marketingConsent: false }, shippingAddress: address });
    console.log("manual", m.order.shippingMinor, m.order.codFeeMinor);
  });
  it("unknown shippingOptionId at quote falls back silently; at order refused", async () => {
    const s = await shop();
    const z = await createShippingZone(db, s.ctx, s.store.id, { name: "IN", countries: ["IN"] });
    await createShippingRate(db, s.ctx, s.store.id, z.id, { name: "Std", type: "flat", priceMinor: 5000 });
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { destination: { country: "IN", stateCode: "TN" }, shippingOptionId: "bogus" });
    console.log("bogus option selected:", q.shipping.selectedId, q.shipping.status);
    await expect(placeOrder(db, order(s, { shippingOptionId: "bogus" }))).rejects.toBeDefined();
  });
  it("disabled zone + enabled none => flat mode; zone for other country; lowercase country", async () => {
    const s = await shop();
    const z = await createShippingZone(db, s.ctx, s.store.id, { name: "US", countries: ["US"] });
    await createShippingRate(db, s.ctx, s.store.id, z.id, { name: "Std", type: "flat", priceMinor: 5000 });
    await expect(placeOrder(db, order(s))).rejects.toMatchObject({ code: "validation" });
  });
});

describe("hunt: refunds/returns/invoices", () => {
  it("refund > paid, double refund, replay w/ different amount", async () => {
    const s = await shop({ price: 10_000 });
    const p = await placeOrder(db, order(s));
    await deliver(s, p.order.id);
    const idem = "refund-key-0001";
    await recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor: 3000, idempotencyKey: idem });
    await expect(recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor: 7001, idempotencyKey: "refund-key-0002" })).rejects.toMatchObject({ code: "validation" });
    // same key different amount
    const again = await recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor: 5000, idempotencyKey: idem });
    console.log("replay different amount ->", again.refundedMinor, "(expected conflict or 3000)");
    await recordRefund(db, s.ctx, s.store.id, p.order.id);
    const o = (await getOrder(db, s.ctx, s.store.id, p.order.id)).order;
    expect(o.refundedMinor).toBe(o.totalMinor);
    await expect(recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor: 1, idempotencyKey: "refund-key-0003" })).rejects.toBeDefined();
    // analyst / staff can't refund
    await expect(recordRefund(db, asRole(s.ctx, "staff"), s.store.id, p.order.id)).rejects.toMatchObject({ code: "forbidden" });
  });
  it("refund on COD unpaid order", async () => {
    const s = await shop({ price: 10_000 });
    const p = await placeOrder(db, order(s));
    await expect(recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor: 100, idempotencyKey: "refund-key-0010" })).rejects.toBeDefined();
  });
  it("return double refund and restock twice", async () => {
    const s = await shop({ price: 10_000, stock: 10 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxRateBp: 500, returnWindowDays: 7, taxInclusive: true });
    const p = await placeOrder(db, order(s, { lines: [{ variantId: s.variant.id, quantity: 3 }] }));
    await deliver(s, p.order.id);
    const view = await getOrderByAccessToken(db, s.store.id, p.accessToken);
    const itemId = view.items[0]!.orderItemId;
    const r1 = await requestReturnByToken(db, s.store.id, p.accessToken, { items: [{ orderItemId: itemId, quantity: 2 }], reason: "too big", resolution: "refund", idempotencyKey: "ret-key-00001" });
    // over-return
    await expect(requestReturnByToken(db, s.store.id, p.accessToken, { items: [{ orderItemId: itemId, quantity: 2 }], reason: "too big", resolution: "refund", idempotencyKey: "ret-key-00002" })).rejects.toMatchObject({ code: "validation" });
    await decideReturn(db, s.ctx, s.store.id, r1.id, "approved");
    const items = r1.items;
    const before = await onHand(s);
    await receiveReturn(db, s.ctx, s.store.id, r1.id, [{ returnItemId: items[0]!.id, action: "restock" }]);
    await expect(receiveReturn(db, s.ctx, s.store.id, r1.id, [{ returnItemId: items[0]!.id, action: "restock" }])).rejects.toBeDefined();
    expect(await onHand(s)).toBe(before + 2);
    const rr = await refundReturn(db, s.ctx, s.store.id, r1.id);
    const rr2 = await refundReturn(db, s.ctx, s.store.id, r1.id);
    expect(rr2.refundMinor).toBe(rr.refundMinor);
    expect((await db.select().from(refunds).where(eq(refunds.orderId, p.order.id))).length).toBe(1);
    // second return for the last unit, refund completes to exactly total
    const r2 = await createReturnForOrder(db, s.ctx, s.store.id, p.order.id, { items: [{ orderItemId: itemId, quantity: 1 }], reason: "damaged", resolution: "refund", idempotencyKey: "ret-key-00003" });
    await decideReturn(db, s.ctx, s.store.id, r2.id, "approved");
    await receiveReturn(db, s.ctx, s.store.id, r2.id, [{ returnItemId: r2.items[0]!.id, action: "write_off" }]);
    const rr3 = await refundReturn(db, s.ctx, s.store.id, r2.id);
    const o = (await getOrder(db, s.ctx, s.store.id, p.order.id)).order;
    console.log("total", o.totalMinor, "refunded", o.refundedMinor, "r1", rr.refundMinor, "r2", rr3.refundMinor, "ship", o.shippingMinor, o.paymentStatus);
    expect(o.refundedMinor).toBeLessThanOrEqual(o.totalMinor);
  });
  it("return item from another order is rejected; exchange on refunded", async () => {
    const s = await shop({ price: 10_000, stock: 10 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { returnWindowDays: 7 });
    const a = await placeOrder(db, order(s));
    const b = await placeOrder(db, order(s));
    await deliver(s, a.order.id); await deliver(s, b.order.id);
    const bView = await getOrderByAccessToken(db, s.store.id, b.accessToken);
    await expect(requestReturnByToken(db, s.store.id, a.accessToken, { items: [{ orderItemId: bView.items[0]!.orderItemId, quantity: 1 }], reason: "nope nope", resolution: "refund", idempotencyKey: "ret-key-00020" })).rejects.toMatchObject({ code: "validation" });
    // idempotency key replay across orders
    const aView = await getOrderByAccessToken(db, s.store.id, a.accessToken);
    await requestReturnByToken(db, s.store.id, a.accessToken, { items: [{ orderItemId: aView.items[0]!.orderItemId, quantity: 1 }], reason: "nope nope", resolution: "refund", idempotencyKey: "ret-key-00021" });
    const e = await requestReturnByToken(db, s.store.id, b.accessToken, { items: [{ orderItemId: bView.items[0]!.orderItemId, quantity: 1 }], reason: "nope nope", resolution: "refund", idempotencyKey: "ret-key-00021" }).catch((x) => x);
    console.log("cross-order idempotency key:", e.code, e.message);
  });
  it("invoice numbers: only on ship, gap free after failed ship, no number after cancel", async () => {
    const s = await shop({ price: 10_000, stock: 10 });
    const ps = [] as string[];
    for (let i = 0; i < 3; i++) ps.push((await placeOrder(db, order(s))).order.id);
    const inv0 = await getInvoiceForMerchant(db, s.ctx, s.store.id, ps[0]!);
    expect(inv0.invoiceNumber).toBeNull();
    for (const id of ps) { await advanceOrderStatus(db, s.ctx, s.store.id, id, "confirmed"); await advanceOrderStatus(db, s.ctx, s.store.id, id, "packed"); }
    await Promise.allSettled([advanceOrderStatus(db, s.ctx, s.store.id, ps[0]!, "shipped"), advanceOrderStatus(db, s.ctx, s.store.id, ps[0]!, "shipped"), advanceOrderStatus(db, s.ctx, s.store.id, ps[1]!, "shipped")]);
    await advanceOrderStatus(db, s.ctx, s.store.id, ps[2]!, "shipped");
    const nums = (await Promise.all(ps.map((id) => getInvoiceForMerchant(db, s.ctx, s.store.id, id)))).map((i) => i.invoiceNumber);
    expect(nums.sort()).toEqual([1, 2, 3]);
    await expect(cancelOrder(db, s.ctx, s.store.id, ps[0]!)).rejects.toBeDefined();
    // skip step
    const x = await placeOrder(db, order(s));
    await expect(advanceOrderStatus(db, s.ctx, s.store.id, x.order.id, "shipped")).rejects.toBeDefined();
  });
  it("GST inclusive + coupon + COD fee: tax lines sum", async () => {
    const s = await shop({ price: 33_333 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxMode: "gst_india", originState: "TN", taxRateBp: 1800, taxInclusive: true });
    const z = await createShippingZone(db, s.ctx, s.store.id, { name: "IN", countries: ["IN"] });
    await createShippingRate(db, s.ctx, s.store.id, z.id, { name: "Std", type: "flat", priceMinor: 4999, codFeeMinor: 1111 });
    const d = await createDiscount(db, s.ctx, s.store.id, { code: "GST1", type: "percentage", value: 777 });
    const p = await placeOrder(db, order(s, { couponCode: d.code, lines: [{ variantId: s.variant.id, quantity: 3 }] }));
    const lines = await db.select().from(orderTaxLines).where(eq(orderTaxLines.orderId, p.order.id));
    const sum = lines.reduce((a, l) => a + l.amountMinor, 0);
    expect(sum).toBe(p.order.taxMinor);
    const d2 = await getOrder(db, s.ctx, s.store.id, p.order.id);
    const itemTax = d2.items.reduce((a, i) => a + i.taxMinor, 0);
    console.log("tax", p.order.taxMinor, "items", itemTax, "total", p.order.totalMinor, "ship", p.order.shippingMinor);
    expect(p.order.totalMinor).toBe(p.order.subtotalMinor - p.order.discountMinor + p.order.shippingMinor);
  });
});
