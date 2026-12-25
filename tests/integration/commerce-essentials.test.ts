import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import {
  auditLogs,
  discountRedemptions,
  discounts,
  emailOutbox,
  inventoryLevels,
  orderTaxLines,
  orders,
  refunds,
  stockMovements,
  stores,
  type Role,
} from "@/server/db/schema";
import { createCategory, createProduct, createVariant } from "@/server/modules/catalogue";
import { createDiscount, discountUsage, getDiscount, listDiscounts, setDiscountEnabled, updateDiscount } from "@/server/modules/discounts";
import { expireUnpaidOrders } from "@/server/modules/order-expiry";
import { getInvoiceByAccessToken, getInvoiceForMerchant } from "@/server/modules/order-invoice";
import { addOrderNote, setOrderTags } from "@/server/modules/order-notes";
import { confirmOnlinePayment } from "@/server/modules/order-payments";
import { quoteCart } from "@/server/modules/order-quote";
import { completeExchange, createReturnForOrder, decideReturn, listReturns, receiveReturn, refundReturn, requestReturnByToken } from "@/server/modules/order-returns";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import {
  advanceOrderStatus,
  cancelOrder,
  createManualOrder,
  getOrder,
  getOrderByAccessToken,
  listOrders,
  markCashCollected,
  placeOrder,
  recordPartialRefund,
  recordRefund,
  updateTracking,
  type PlaceOrderInput,
} from "@/server/modules/orders";
import { createShippingRate, createShippingZone, deleteShippingZone, listShippingZones, updateShippingRate } from "@/server/modules/shipping";
import { createNativeStore, loadPublishReadiness, nativeStoreChecklist } from "@/server/modules/stores";
import { deleteTaxRate, listTaxRates, saveTaxRate } from "@/server/modules/tax";
import { fakePaymentProvider } from "@/server/payments";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
afterEach(() => vi.unstubAllEnvs());

const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
let n = 0;
const key = () => `idem-${++n}-${Math.random().toString(36).slice(2, 10)}`;
const address = { line1: "12 Test Street", city: "Chennai", stateCode: "TN", postalCode: "600001", country: "IN" };

async function shop(opts: { stock?: number; price?: number; online?: boolean } = {}) {
  const ctx = await makeTenant(db, "ce");
  const store = await createNativeStore(db, ctx, { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: opts.online ?? false });
  const product = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: opts.price ?? 100_000, status: "active" });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `SC-${++n}`, title: "Default", initialStock: opts.stock ?? 20 });
  return { ctx, store, product, variant };
}
type Shop = Awaited<ReturnType<typeof shop>>;

function order(s: Shop, over: Partial<PlaceOrderInput> = {}): PlaceOrderInput {
  return {
    storeId: s.store.id,
    idempotencyKey: key(),
    lines: [{ variantId: s.variant.id, quantity: 1 }],
    customer: { name: "Asha Buyer", email: `b${++n}@example.test`, marketingConsent: false },
    shippingAddress: address,
    paymentMethod: "cod",
    ...over,
  };
}
const onHand = async (s: Shop, variantId = s.variant.id) => (await db.select().from(inventoryLevels).where(and(eq(inventoryLevels.storeId, s.store.id), eq(inventoryLevels.variantId, variantId))))[0]!.onHand;
const coupon = (s: Shop, over: Record<string, unknown> = {}) => createDiscount(db, s.ctx, s.store.id, { code: `SAVE${++n}`, type: "percentage", value: 1000, ...over } as never);
const usedCount = async (id: string) => (await db.select().from(discounts).where(eq(discounts.id, id)))[0]!.usedCount;

/** Walks an order to delivered and (for cash orders) records the cash, so it counts as paid. */
async function deliver(s: Shop, orderId: string, pay = true) {
  for (const to of ["confirmed", "packed", "shipped", "delivered"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, orderId, to);
  if (pay) await markCashCollected(db, s.ctx, s.store.id, orderId);
}

describe("coupons", () => {
  it("are unique per store without regard to case, and apply only on the server", async () => {
    const s = await shop();
    const d = await createDiscount(db, s.ctx, s.store.id, { code: "welcome10", type: "percentage", value: 1000 });
    expect(d.code).toBe("WELCOME10");
    await expect(createDiscount(db, s.ctx, s.store.id, { code: "Welcome10", type: "fixed", value: 100 })).rejects.toMatchObject({ code: "conflict" });
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: "wElCoMe10" });
    expect(q).toMatchObject({ discountMinor: 10_000, totalMinor: 90_000, couponError: null, coupon: { code: "WELCOME10", amountMinor: 10_000 } });
    const other = await shop();
    await expect(createDiscount(db, other.ctx, other.store.id, { code: "WELCOME10", type: "fixed", value: 100 })).resolves.toMatchObject({ code: "WELCOME10" });
  });

  it("report a truthful reason when a code cannot be used, and never go below zero", async () => {
    const s = await shop({ price: 5000 });
    const q1 = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: "NOPE" });
    expect(q1).toMatchObject({ coupon: null, discountMinor: 0, couponError: "This code is not valid." });
    const min = await coupon(s, { minOrderMinor: 10_000 });
    expect((await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: min.code })).couponError).toContain("at least");
    const later = await coupon(s, { startsAt: new Date(Date.now() + 3_600_000) });
    expect((await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: later.code })).couponError).toBe("This code is not active yet.");
    const ended = await coupon(s, { startsAt: new Date(Date.now() - 7_200_000), endsAt: new Date(Date.now() - 3_600_000) });
    expect((await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: ended.code })).couponError).toBe("This code has expired.");
    const off = await coupon(s);
    await setDiscountEnabled(db, s.ctx, s.store.id, off.id, false);
    expect((await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: off.code })).couponError).toBe("This code is not valid.");
    const huge = await coupon(s, { type: "fixed", value: 9_999_900 });
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: huge.code });
    expect(q).toMatchObject({ discountMinor: 5000, totalMinor: 0 });
    // A code that cannot be applied refuses the order instead of charging the full price silently.
    await expect(placeOrder(db, order(s, { couponCode: "NOPE" }))).rejects.toMatchObject({ code: "validation", fieldErrors: { couponCode: "This code is not valid." } });
  });

  it("apply only to the selected category", async () => {
    const s = await shop({ price: 10_000 });
    const cat = await createCategory(db, s.ctx, s.store.id, { name: "Bags" });
    const bag = await createProduct(db, s.ctx, s.store.id, { name: "Bag", basePriceMinor: 30_000, status: "active", categoryId: cat.id });
    const { variant } = await createVariant(db, s.ctx, s.store.id, bag.id, { sku: `BG-${++n}`, title: "Default", initialStock: 5 });
    const d = await coupon(s, { appliesTo: "categories", targetIds: [cat.id] });
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }, { variantId: variant.id, quantity: 1 }], { couponCode: d.code });
    expect(q.discountMinor).toBe(3000);
    expect(q.lines.find((l) => l.variantId === s.variant.id)!.discountMinor).toBe(0);
    expect((await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: d.code })).couponError).toBe("This code does not apply to the items in your cart.");
    // A target from another store is refused.
    const other = await shop();
    await expect(coupon(s, { appliesTo: "products", targetIds: [other.product.id] })).rejects.toMatchObject({ code: "validation" });
  });

  it("concurrent orders can never exceed the total cap", async () => {
    const s = await shop({ stock: 50 });
    const d = await coupon(s, { usageLimit: 3 });
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => placeOrder(db, order(s, { couponCode: d.code }))));
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(ok).toHaveLength(3);
    expect(await usedCount(d.id)).toBe(3);
    expect(await db.select().from(discountRedemptions).where(eq(discountRedemptions.discountId, d.id))).toHaveLength(3);
    // The losers took no stock and left no order behind.
    expect(await onHand(s)).toBe(47);
    expect((await listOrders(db, s.ctx, s.store.id, {})).total).toBe(3);
    expect((await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { couponCode: d.code })).couponError).toBe("This code has been fully used.");
  });

  it("enforce the per-customer cap by checkout contact", async () => {
    const s = await shop();
    const d = await coupon(s, { perCustomerLimit: 1 });
    const customer = { name: "Asha Buyer", email: "repeat@example.test", marketingConsent: false };
    await placeOrder(db, order(s, { couponCode: d.code, customer }));
    await expect(placeOrder(db, order(s, { couponCode: d.code, customer: { ...customer, email: "REPEAT@example.test" } }))).rejects.toMatchObject({ fieldErrors: { couponCode: expect.stringContaining("already used") } });
    await expect(placeOrder(db, order(s, { couponCode: d.code }))).resolves.toBeTruthy();
    expect(await usedCount(d.id)).toBe(2);
  });

  it("treat the same phone written differently as one customer", async () => {
    const s = await shop();
    const d = await coupon(s, { perCustomerLimit: 1 });
    const buyer = (n: number, phone: string) => ({ name: "Asha Buyer", email: `phone-${n}@example.test`, phone, marketingConsent: false });
    await placeOrder(db, order(s, { couponCode: d.code, customer: buyer(1, "+91 98765 43210") }));
    for (const [i, phone] of ["9876543210", "098765 43210", "+919876543210"].entries()) {
      await expect(placeOrder(db, order(s, { couponCode: d.code, customer: buyer(i + 2, phone) }))).rejects.toMatchObject({ fieldErrors: { couponCode: expect.stringContaining("already used") } });
    }
    await expect(placeOrder(db, order(s, { couponCode: d.code, customer: buyer(9, "9876543211") }))).resolves.toBeTruthy();
  });

  it("a cancelled order gives its use back, once", async () => {
    const s = await shop();
    const d = await coupon(s, { usageLimit: 1 });
    const p = await placeOrder(db, order(s, { couponCode: d.code }));
    expect(p.order).toMatchObject({ discountMinor: 10_000, discountCode: d.code, totalMinor: 90_000 });
    await expect(placeOrder(db, order(s, { couponCode: d.code }))).rejects.toMatchObject({ fieldErrors: { couponCode: "This code has been fully used." } });
    await cancelOrder(db, s.ctx, s.store.id, p.order.id, {});
    expect(await usedCount(d.id)).toBe(0);
    const usage = await discountUsage(db, s.ctx, s.store.id, d.id);
    expect(usage).toMatchObject({ activeUses: 0, releasedUses: 1, discountGivenMinor: 0 });
    await expect(placeOrder(db, order(s, { couponCode: d.code }))).resolves.toBeTruthy();
    expect(await usedCount(d.id)).toBe(1);
  });

  it("an expired unpaid online order gives its use back", async () => {
    const s = await shop({ online: true });
    const d = await coupon(s, { usageLimit: 1 });
    const p = await placeOrder(db, order(s, { couponCode: d.code, paymentMethod: "online" }));
    expect(await usedCount(d.id)).toBe(1);
    await expireUnpaidOrders(db, { now: new Date(p.order.placedAt.getTime() + 24 * 3_600_000) });
    expect((await db.select().from(orders).where(eq(orders.id, p.order.id)))[0]!.status).toBe("cancelled");
    expect(await usedCount(d.id)).toBe(0);
    const [r] = await db.select().from(discountRedemptions).where(eq(discountRedemptions.orderId, p.order.id));
    expect(r!.releasedAt).not.toBeNull();
  });

  it("changes are audited and the list is bounded to the store", async () => {
    const s = await shop();
    const d = await coupon(s);
    await updateDiscount(db, s.ctx, s.store.id, d.id, { code: d.code, type: "fixed", value: 500 });
    await setDiscountEnabled(db, s.ctx, s.store.id, d.id, false);
    const actions = (await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, s.ctx.tenantId), eq(auditLogs.targetId, d.id)))).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["discount.created", "discount.updated"]));
    expect(actions.some((a) => a.includes("disabled") || a.includes("enabled"))).toBe(true);
    expect(await listDiscounts(db, s.ctx, s.store.id)).toHaveLength(1);
  });
});

describe("shipping zones", () => {
  it("a new store has no zones and charges only the merchant's flat fee; nothing is invented", async () => {
    const s = await shop();
    expect(await listShippingZones(db, s.ctx, s.store.id)).toEqual([]);
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }]);
    expect(q.shipping).toMatchObject({ mode: "flat", status: "ok", selectedId: "flat" });
    expect(q.shippingMinor).toBe(0);
    // The publish checklist item still needs the merchant's explicit review.
    const [row] = await db.select().from(stores).where(eq(stores.id, s.store.id));
    const ready = await loadPublishReadiness(db, s.ctx.tenantId, s.store.id);
    const item = nativeStoreChecklist(row!, ready.catalogReady, ready).find((i) => i.key === "shipping_tax");
    expect(item?.state).toBe("not_started");
  });

  it("offers only the methods valid for the address, and says so when there are none", async () => {
    const s = await shop();
    const south = await createShippingZone(db, s.ctx, s.store.id, { name: "South", countries: ["IN"], states: ["TN", "KA"] });
    await createShippingRate(db, s.ctx, s.store.id, south.id, { name: "Standard", type: "flat", priceMinor: 4900, freeOverMinor: 200_000, codFeeMinor: 2500, etaText: "3 to 5 working days" });
    const lines = [{ variantId: s.variant.id, quantity: 1 }];
    const cart = await quoteCart(db, s.store.id, lines);
    expect(cart.shipping.status).toBe("address_needed");
    const tn = await quoteCart(db, s.store.id, lines, { destination: { country: "IN", stateCode: "TN", postalCode: "600001" }, paymentMethod: "cod" });
    expect(tn.shipping.options).toHaveLength(1);
    expect(tn.shipping.options[0]).toMatchObject({ name: "Standard", priceMinor: 4900, codFeeMinor: 2500, etaText: "3 to 5 working days" });
    expect(tn).toMatchObject({ shippingMinor: 7400, codFeeMinor: 2500, totalMinor: 107_400 });
    const free = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 2 }], { destination: { country: "IN", stateCode: "KA" } });
    expect(free.shippingMinor).toBe(0);
    const mh = await quoteCart(db, s.store.id, lines, { destination: { country: "IN", stateCode: "MH", postalCode: "411001" } });
    expect(mh.shipping).toMatchObject({ status: "undeliverable", options: [] });
    await expect(placeOrder(db, order(s, { shippingAddress: { ...address, stateCode: "MH", postalCode: "411001" } }))).rejects.toMatchObject({
      code: "validation",
      fieldErrors: { "shippingAddress.postalCode": "We do not deliver to this address yet." },
    });
    const placed = await placeOrder(db, order(s));
    expect(placed.order).toMatchObject({ shippingMinor: 7400, codFeeMinor: 2500, shippingMethod: { kind: "rate", name: "Standard", etaText: "3 to 5 working days" } });
    // A later price change never alters the placed order.
    const [zone] = await listShippingZones(db, s.ctx, s.store.id);
    await updateShippingRate(db, s.ctx, s.store.id, zone!.rates[0]!.id, { name: "Standard", type: "flat", priceMinor: 9900 });
    expect((await getOrder(db, s.ctx, s.store.id, placed.order.id)).order.shippingMinor).toBe(7400);
    await deleteShippingZone(db, s.ctx, s.store.id, south.id);
    expect((await getOrder(db, s.ctx, s.store.id, placed.order.id)).order.shippingMethod?.name).toBe("Standard");
  });

  it("weight rates need a weight on every item; pickup is offered when the merchant turns it on", async () => {
    const s = await shop();
    const zone = await createShippingZone(db, s.ctx, s.store.id, { name: "India", countries: ["IN"] });
    await createShippingRate(db, s.ctx, s.store.id, zone.id, { name: "By weight", type: "weight", weightTiers: [{ uptoGrams: 500, priceMinor: 4000 }, { uptoGrams: 2000, priceMinor: 9000 }] });
    const dest = { destination: { country: "IN", stateCode: "TN" } };
    expect((await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], dest)).shipping.status).toBe("undeliverable");
    const heavy = await createProduct(db, s.ctx, s.store.id, { name: "Lamp", basePriceMinor: 5000, status: "active" });
    const { variant } = await createVariant(db, s.ctx, s.store.id, heavy.id, { sku: `LP-${++n}`, title: "Default", initialStock: 9, weightGrams: 400 });
    expect((await quoteCart(db, s.store.id, [{ variantId: variant.id, quantity: 1 }], dest)).shippingMinor).toBe(4000);
    expect((await quoteCart(db, s.store.id, [{ variantId: variant.id, quantity: 2 }], dest)).shippingMinor).toBe(9000);
    expect((await quoteCart(db, s.store.id, [{ variantId: variant.id, quantity: 6 }], dest)).shipping.status).toBe("undeliverable");
    await updateCommerceSettings(db, s.ctx, s.store.id, { pickupEnabled: true });
    const q = await quoteCart(db, s.store.id, [{ variantId: variant.id, quantity: 6 }], { ...dest, shippingOptionId: "pickup" });
    expect(q.shipping).toMatchObject({ status: "ok", selectedId: "pickup" });
    expect(q.shippingMinor).toBe(0);
  });
});

describe("tax", () => {
  it("splits GST into CGST + SGST inside the origin state and IGST outside, and stores the lines on the order", async () => {
    const s = await shop({ price: 100_000 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxMode: "gst_india", originState: "TN", taxRateBp: 1800 });
    const intra = await placeOrder(db, order(s));
    expect(intra.order).toMatchObject({ taxMinor: 18_000, totalMinor: 118_000 });
    const lines = await db.select().from(orderTaxLines).where(eq(orderTaxLines.orderId, intra.order.id));
    expect(lines.map((l) => [l.label, l.ratePpm, l.baseMinor, l.amountMinor]).sort()).toEqual([
      ["CGST", 90_000, 100_000, 9000],
      ["SGST", 90_000, 100_000, 9000],
    ]);
    const inter = await placeOrder(db, order(s, { shippingAddress: { ...address, stateCode: "KA", postalCode: "560001" } }));
    const interLines = await db.select().from(orderTaxLines).where(eq(orderTaxLines.orderId, inter.order.id));
    expect(interLines.map((l) => [l.label, l.ratePpm, l.amountMinor])).toEqual([["IGST", 180_000, 18_000]]);
    // GST needs the state: an Indian address without one is refused, not guessed.
    await expect(placeOrder(db, order(s, { shippingAddress: { ...address, stateCode: undefined } }))).rejects.toMatchObject({ fieldErrors: { "shippingAddress.state": expect.any(String) } });
  });

  it("a later rate change never alters a placed order", async () => {
    const s = await shop({ price: 100_000 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxMode: "gst_india", originState: "TN", taxRateBp: 1800 });
    const p = await placeOrder(db, order(s));
    const before = await getOrder(db, s.ctx, s.store.id, p.order.id);
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxRateBp: 2800, taxMode: "simple", originState: null });
    const after = await getOrder(db, s.ctx, s.store.id, p.order.id);
    expect(after.order).toMatchObject({ taxMinor: 18_000, totalMinor: 118_000 });
    expect(after.taxLines).toEqual(before.taxLines);
    expect(after.items[0]).toMatchObject({ taxMinor: 18_000, taxRateBp: 1800 });
    expect((await placeOrder(db, order(s))).order.taxMinor).toBe(28_000);
  });

  it("uses the product rate, then the category rate, then the store default, and keeps the HSN code", async () => {
    const s = await shop({ price: 10_000 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxMode: "gst_india", originState: "TN", taxRateBp: 1800 });
    const cat = await createCategory(db, s.ctx, s.store.id, { name: "Books", taxRateBp: 0, hsnCode: "4901" });
    const book = await createProduct(db, s.ctx, s.store.id, { name: "Book", basePriceMinor: 10_000, status: "active", categoryId: cat.id });
    const b = await createVariant(db, s.ctx, s.store.id, book.id, { sku: `BK-${++n}`, title: "Default", initialStock: 5 });
    const tea = await createProduct(db, s.ctx, s.store.id, { name: "Tea", basePriceMinor: 10_000, status: "active", categoryId: cat.id, taxRateBp: 500, hsnCode: "0902" });
    const t = await createVariant(db, s.ctx, s.store.id, tea.id, { sku: `TE-${++n}`, title: "Default", initialStock: 5 });
    const p = await placeOrder(db, order(s, { lines: [{ variantId: s.variant.id, quantity: 1 }, { variantId: b.variant.id, quantity: 1 }, { variantId: t.variant.id, quantity: 1 }] }));
    const { items } = await getOrder(db, s.ctx, s.store.id, p.order.id);
    const by = (name: string) => items.find((i) => i.productName === name)!;
    expect(by("Scarf")).toMatchObject({ taxRateBp: 1800, taxMinor: 1800, hsnCode: null });
    expect(by("Book")).toMatchObject({ taxRateBp: 0, taxMinor: 0, hsnCode: "4901" });
    expect(by("Tea")).toMatchObject({ taxRateBp: 500, taxMinor: 500, hsnCode: "0902" });
    expect(p.order.taxMinor).toBe(2300);
  });

  it("uses the merchant's rate for another country and shows inclusive tax without adding it", async () => {
    const s = await shop({ price: 11_000 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxRateBp: 0, taxInclusive: true });
    await saveTaxRate(db, s.ctx, s.store.id, { country: "GB", label: "VAT", rateBp: 1000 });
    await saveTaxRate(db, s.ctx, s.store.id, { country: "GB", label: "VAT", rateBp: 1000 }); // upsert, not a duplicate
    expect(await listTaxRates(db, s.ctx, s.store.id)).toHaveLength(1);
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { destination: { country: "GB" } });
    expect(q).toMatchObject({ taxMinor: 1000, totalMinor: 11_000, taxInclusive: true });
    expect(q.taxLines).toEqual([{ label: "VAT", ratePpm: 100_000, amountMinor: 1000 }]);
    expect((await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { destination: { country: "IN", stateCode: "TN" } })).taxMinor).toBe(0);
    await expect(updateCommerceSettings(db, s.ctx, s.store.id, { taxMode: "gst_india", originState: null })).rejects.toMatchObject({ fieldErrors: { originState: expect.any(String) } });
  });
});

describe("returns and refunds", () => {
  async function delivered(opts: { quantity?: number; coupon?: boolean; window?: number | null } = {}) {
    const s = await shop({ price: 10_000 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxRateBp: 500, returnWindowDays: opts.window === undefined ? 7 : opts.window });
    const d = opts.coupon ? await coupon(s, { type: "fixed", value: 1000 }) : null;
    const p = await placeOrder(db, order(s, { lines: [{ variantId: s.variant.id, quantity: opts.quantity ?? 3 }], ...(d ? { couponCode: d.code } : {}) }));
    await deliver(s, p.order.id);
    const view = await getOrderByAccessToken(db, s.store.id, p.accessToken);
    return { s, p, itemId: view.items[0]!.orderItemId };
  }
  const req = (itemId: string, quantity = 1, resolution: "refund" | "exchange" = "refund") => ({ items: [{ orderItemId: itemId, quantity }], reason: "Wrong size", resolution, idempotencyKey: key() });

  it("the buyer can request a return only inside the merchant's window, per item and quantity", async () => {
    const { s, p, itemId } = await delivered();
    const view = await getOrderByAccessToken(db, s.store.id, p.accessToken);
    expect(view.returnPolicy).toMatchObject({ windowDays: 7, canRequest: true });
    const input = req(itemId, 2);
    const r = await requestReturnByToken(db, s.store.id, p.accessToken, input);
    expect(r).toMatchObject({ status: "requested", requestedBy: "buyer" });
    expect((await requestReturnByToken(db, s.store.id, p.accessToken, input)).id).toBe(r.id); // same key = same request
    await expect(requestReturnByToken(db, s.store.id, p.accessToken, req(itemId, 2))).rejects.toMatchObject({ code: "validation" }); // only 1 left
    await expect(requestReturnByToken(db, s.store.id, "x".repeat(43), req(itemId))).rejects.toMatchObject({ code: "not_found" });

    const off = await delivered({ window: null });
    await expect(requestReturnByToken(db, off.s.store.id, off.p.accessToken, req(off.itemId))).rejects.toMatchObject({ code: "conflict" });
    await db.update(orders).set({ deliveredAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(orders.id, p.order.id));
    await expect(requestReturnByToken(db, s.store.id, p.accessToken, req(itemId))).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("closed") });

    const notYet = await shop();
    await updateCommerceSettings(db, notYet.ctx, notYet.store.id, { returnWindowDays: 7 });
    const np = await placeOrder(db, order(notYet));
    const nv = await getOrderByAccessToken(db, notYet.store.id, np.accessToken);
    await expect(requestReturnByToken(db, notYet.store.id, np.accessToken, req(nv.items[0]!.orderItemId))).rejects.toMatchObject({ code: "conflict" });
  });

  it("moves only along requested -> approved -> received -> refunded and rejects every shortcut", async () => {
    const { s, p, itemId } = await delivered();
    const r = await requestReturnByToken(db, s.store.id, p.accessToken, req(itemId));
    await expect(refundReturn(db, s.ctx, s.store.id, r.id)).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(receiveReturn(db, s.ctx, s.store.id, r.id, [{ returnItemId: r.items[0]!.id, action: "restock" }])).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(decideReturn(db, s.ctx, s.store.id, r.id, "rejected")).rejects.toMatchObject({ code: "validation" }); // a reason is required
    await decideReturn(db, s.ctx, s.store.id, r.id, "approved", "Send it back to our shop.");
    await expect(decideReturn(db, s.ctx, s.store.id, r.id, "rejected", "Changed my mind")).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(refundReturn(db, s.ctx, s.store.id, r.id)).rejects.toMatchObject({ code: "invalid_transition" });
    await receiveReturn(db, s.ctx, s.store.id, r.id, [{ returnItemId: r.items[0]!.id, action: "restock" }]);
    const done = await refundReturn(db, s.ctx, s.store.id, r.id);
    expect(done.ret.status).toBe("refunded");
    await expect(completeExchange(db, s.ctx, s.store.id, r.id)).rejects.toMatchObject({ code: "invalid_transition" });
    const buyer = await getOrderByAccessToken(db, s.store.id, p.accessToken);
    expect(buyer.returns[0]).toMatchObject({ status: "refunded", merchantNote: "Send it back to our shop." });

    const second = await requestReturnByToken(db, s.store.id, p.accessToken, req(itemId));
    await decideReturn(db, s.ctx, s.store.id, second.id, "rejected", "Outside our policy.");
    await expect(decideReturn(db, s.ctx, s.store.id, second.id, "approved")).rejects.toMatchObject({ code: "invalid_transition" });
    // A rejected return frees the unit for a new request.
    await expect(requestReturnByToken(db, s.store.id, p.accessToken, req(itemId, 2))).resolves.toMatchObject({ status: "requested" });
  });

  it("restocks once per returned line (idempotent ledger) or writes the goods off as damaged", async () => {
    const { s, p, itemId } = await delivered({ quantity: 4 });
    expect(await onHand(s)).toBe(16);
    const a = await requestReturnByToken(db, s.store.id, p.accessToken, req(itemId, 2));
    await decideReturn(db, s.ctx, s.store.id, a.id, "approved");
    const decisions = [{ returnItemId: a.items[0]!.id, action: "restock" as const }];
    const both = await Promise.allSettled([receiveReturn(db, s.ctx, s.store.id, a.id, decisions), receiveReturn(db, s.ctx, s.store.id, a.id, decisions)]);
    expect(both.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(await onHand(s)).toBe(18);
    const moves = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, s.variant.id), eq(stockMovements.idempotencyKey, `return-in:${a.items[0]!.id}`)));
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ delta: 2, reason: "returned" });

    const b = await requestReturnByToken(db, s.store.id, p.accessToken, req(itemId, 1));
    await decideReturn(db, s.ctx, s.store.id, b.id, "approved");
    await expect(receiveReturn(db, s.ctx, s.store.id, b.id, [])).rejects.toMatchObject({ code: "validation" });
    await receiveReturn(db, s.ctx, s.store.id, b.id, [{ returnItemId: b.items[0]!.id, action: "write_off" }]);
    expect(await onHand(s)).toBe(18); // came back and was scrapped
    const off = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, s.variant.id), eq(stockMovements.idempotencyKey, `return-writeoff:${b.items[0]!.id}`)));
    expect(off[0]).toMatchObject({ delta: -1, reason: "damaged" });
  });

  it("refunds the returned items with their share of discount and tax, and never more than was paid", async () => {
    // 3 x 100.00, fixed 10.00 coupon, 5% tax: paid for goods = 300 - 10 + 14.50 = 304.50
    const { s, p, itemId } = await delivered({ coupon: true });
    expect(p.order).toMatchObject({ subtotalMinor: 30_000, discountMinor: 1000, taxMinor: 1450, totalMinor: 30_450 });
    const amounts: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await requestReturnByToken(db, s.store.id, p.accessToken, req(itemId, 1));
      await decideReturn(db, s.ctx, s.store.id, r.id, "approved");
      await receiveReturn(db, s.ctx, s.store.id, r.id, [{ returnItemId: r.items[0]!.id, action: "restock" }]);
      const done = await refundReturn(db, s.ctx, s.store.id, r.id);
      amounts.push(done.refundMinor);
      expect((await refundReturn(db, s.ctx, s.store.id, r.id)).refundMinor).toBe(done.refundMinor); // repeat = same result, no second refund
    }
    expect(amounts).toEqual([10_150, 10_150, 10_150]);
    const o = (await getOrder(db, s.ctx, s.store.id, p.order.id)).order;
    expect(o).toMatchObject({ refundedMinor: 30_450, paymentStatus: "refunded" });
    expect(await db.select().from(refunds).where(eq(refunds.orderId, p.order.id))).toHaveLength(3);
    await expect(recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor: 1, idempotencyKey: key() })).rejects.toMatchObject({ code: "conflict" });
  });

  it("part refunds are tracked, capped at what is still paid, and repeat-safe", async () => {
    const { s, p } = await delivered({ quantity: 1 }); // total 105.00
    const k = key();
    const first = await recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor: 4000, idempotencyKey: k, note: "Goodwill" });
    expect(first).toMatchObject({ refundedMinor: 4000, paymentStatus: "paid" });
    expect((await recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor: 4000, idempotencyKey: k })).refundedMinor).toBe(4000);
    await expect(recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor: 6501, idempotencyKey: key() })).rejects.toMatchObject({ code: "validation" });
    const race = await Promise.allSettled([4000, 4000].map((amountMinor) => recordPartialRefund(db, s.ctx, s.store.id, p.order.id, { amountMinor, idempotencyKey: key() })));
    expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rest = await recordRefund(db, s.ctx, s.store.id, p.order.id);
    expect(rest).toMatchObject({ refundedMinor: 10_500, paymentStatus: "refunded" });
    const rows = await db.select().from(refunds).where(eq(refunds.orderId, p.order.id));
    expect(rows.reduce((a, r) => a + r.amountMinor, 0)).toBe(10_500);
    expect(rows.every((r) => r.status === "recorded")).toBe(true); // never "sent": no provider can move money
    const audits = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, s.ctx.tenantId), eq(auditLogs.targetId, p.order.id)));
    expect(audits.filter((a) => a.action.includes("refund")).length).toBeGreaterThanOrEqual(3);
    // An unpaid order has nothing to refund.
    const unpaid = await shop();
    const up = await placeOrder(db, order(unpaid));
    await expect(recordPartialRefund(db, unpaid.ctx, unpaid.store.id, up.order.id, { amountMinor: 100, idempotencyKey: key() })).rejects.toMatchObject({ code: "invalid_transition" });
  });

  it("an exchange closes the return without a refund; staff can record a return for a shipped order", async () => {
    const { s, p, itemId } = await delivered();
    const r = await createReturnForOrder(db, s.ctx, s.store.id, p.order.id, req(itemId, 1, "exchange"));
    expect(r.requestedBy).toBe("user");
    await decideReturn(db, s.ctx, s.store.id, r.id, "approved");
    await receiveReturn(db, s.ctx, s.store.id, r.id, [{ returnItemId: r.items[0]!.id, action: "restock" }]);
    expect((await completeExchange(db, s.ctx, s.store.id, r.id, "Sent size M")).status).toBe("exchanged");
    expect((await getOrder(db, s.ctx, s.store.id, p.order.id)).order.refundedMinor).toBe(0);
    expect((await listReturns(db, s.ctx, s.store.id, { status: "exchanged" })).map((x) => x.id)).toEqual([r.id]);
  });
});

describe("invoices", () => {
  it("issues a gap-free number when the order ships and freezes the seller details", async () => {
    const s = await shop();
    await updateCommerceSettings(db, s.ctx, s.store.id, { sellerLegalName: "Aurora Goods LLP", sellerAddress: "1 Mill Road, Chennai", sellerTaxId: "33ABCDE1234F1Z5", sellerTaxIdLabel: "GSTIN" });
    const p = await placeOrder(db, order(s));
    const before = await getInvoiceByAccessToken(db, s.store.id, p.accessToken);
    expect(before).toMatchObject({ kind: "order_summary", invoiceNumber: null });
    await advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, "confirmed");
    await advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, "packed");
    const shipped = await advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, "shipped", { carrier: "BlueDart", trackingNumber: "BD123", trackingUrl: "https://track.example.test/BD123" });
    expect(shipped).toMatchObject({ invoiceNumber: 1, carrier: "BlueDart", trackingNumber: "BD123" });
    await updateCommerceSettings(db, s.ctx, s.store.id, { sellerLegalName: "Renamed Ltd", sellerTaxId: null });
    const inv = await getInvoiceForMerchant(db, s.ctx, s.store.id, p.order.id);
    expect(inv).toMatchObject({ kind: "tax_invoice", invoiceNumber: 1, seller: { legalName: "Aurora Goods LLP", taxId: "33ABCDE1234F1Z5", taxIdLabel: "GSTIN" } });
    expect((await getInvoiceByAccessToken(db, s.store.id, p.accessToken)).invoiceNumber).toBe(1);
    // Without a tax id at issue time it is an invoice, never a "tax invoice".
    const p2 = await placeOrder(db, order(s));
    for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, p2.order.id, to);
    expect(await getInvoiceForMerchant(db, s.ctx, s.store.id, p2.order.id)).toMatchObject({ kind: "invoice", invoiceNumber: 2 });
    await expect(getInvoiceByAccessToken(db, s.store.id, "y".repeat(43))).rejects.toMatchObject({ code: "not_found" });
  });

  it("numbers stay unique and gap-free when orders ship at the same time; cancelled orders use no number", async () => {
    const s = await shop({ stock: 50 });
    const placed = [];
    for (let i = 0; i < 6; i++) placed.push(await placeOrder(db, order(s)));
    await cancelOrder(db, s.ctx, s.store.id, placed[0]!.order.id, {});
    const live = placed.slice(1);
    for (const p of live) for (const to of ["confirmed", "packed"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, to);
    await Promise.all(live.map((p) => advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, "shipped")));
    const numbers = (await db.select().from(orders).where(eq(orders.storeId, s.store.id))).map((o) => o.invoiceNumber).filter((x): x is number => x !== null);
    expect(numbers.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    // Shipping the same order twice is refused and uses no number.
    await expect(advanceOrderStatus(db, s.ctx, s.store.id, live[0]!.order.id, "shipped")).rejects.toMatchObject({ code: "invalid_transition" });
    const next = await placeOrder(db, order(s));
    for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, next.order.id, to);
    expect((await getOrder(db, s.ctx, s.store.id, next.order.id)).order.invoiceNumber).toBe(6);
  });
});

describe("fulfilment, notes, tags, emails and manual orders", () => {
  it("tracking links must be https and the buyer sees them once shipped", async () => {
    const s = await shop();
    const p = await placeOrder(db, order(s));
    await advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, "confirmed");
    await advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, "packed");
    await expect(advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, "shipped", { trackingUrl: "http://track.example.test/1" })).rejects.toMatchObject({ code: "validation" });
    await expect(advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, "shipped", { trackingUrl: "javascript:alert(1)" })).rejects.toMatchObject({ code: "validation" });
    expect((await getOrder(db, s.ctx, s.store.id, p.order.id)).order).toMatchObject({ status: "packed", invoiceNumber: null });
    await expect(updateTracking(db, s.ctx, s.store.id, p.order.id, { carrier: "X" })).rejects.toMatchObject({ code: "conflict" });
    await advanceOrderStatus(db, s.ctx, s.store.id, p.order.id, "shipped");
    expect((await getOrderByAccessToken(db, s.store.id, p.accessToken)).tracking).toBeNull();
    await updateTracking(db, s.ctx, s.store.id, p.order.id, { carrier: "Delhivery", trackingNumber: "D-9", trackingUrl: "https://track.example.test/D-9" });
    expect((await getOrderByAccessToken(db, s.store.id, p.accessToken)).tracking).toEqual({ carrier: "Delhivery", number: "D-9", url: "https://track.example.test/D-9" });
  });

  it("queues placed, shipped, delivered and refunded emails once each (nothing is claimed as delivered)", async () => {
    const s = await shop();
    const customer = { name: "Asha Buyer", email: `mail${++n}@example.test`, marketingConsent: false };
    const p = await placeOrder(db, order(s, { customer }));
    await deliver(s, p.order.id);
    await recordRefund(db, s.ctx, s.store.id, p.order.id);
    const mails = await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, customer.email));
    expect(mails.map((m) => m.templateId).sort()).toEqual(["order_delivered", "order_placed", "order_refunded", "order_shipped"]);
    // A phone-only buyer gets no email row at all.
    const phoneOnly = await placeOrder(db, order(s, { customer: { name: "Ravi", phone: "+919876543210", marketingConsent: false } }));
    expect(phoneOnly.order.contactEmail).toBeNull();
  });

  it("notes and tags are team-only, bounded and never shown to the buyer", async () => {
    const s = await shop();
    const p = await placeOrder(db, order(s));
    await addOrderNote(db, s.ctx, s.store.id, p.order.id, { body: "Customer asked for gift wrap" });
    await expect(addOrderNote(db, s.ctx, s.store.id, p.order.id, { body: "   " })).rejects.toMatchObject({ code: "validation" });
    const tagged = await setOrderTags(db, s.ctx, s.store.id, p.order.id, ["Gift", "gift", " urgent "]);
    expect(tagged.tags).toEqual(["gift", "urgent"]);
    await expect(setOrderTags(db, s.ctx, s.store.id, p.order.id, Array.from({ length: 11 }, (_, i) => `t${i}`))).rejects.toMatchObject({ code: "validation" });
    expect((await getOrder(db, s.ctx, s.store.id, p.order.id)).notes).toHaveLength(1);
    expect((await listOrders(db, s.ctx, s.store.id, { tag: "urgent" })).rows.map((o) => o.id)).toEqual([p.order.id]);
    expect(JSON.stringify(await getOrderByAccessToken(db, s.store.id, p.accessToken))).not.toContain("gift wrap");
  });

  it("a staff-entered order uses the same pricing, coupon and stock rules", async () => {
    const s = await shop({ price: 10_000, stock: 3 });
    await updateCommerceSettings(db, s.ctx, s.store.id, { taxRateBp: 500 });
    const d = await coupon(s, { usageLimit: 1 });
    const input = { idempotencyKey: key(), lines: [{ variantId: s.variant.id, quantity: 2 }], customer: { name: "Phone Buyer", phone: "+919812345678", marketingConsent: false }, shippingAddress: address, couponCode: d.code };
    const m = await createManualOrder(db, s.ctx, s.store.id, input);
    expect(m.order).toMatchObject({ source: "manual", createdByUserId: s.ctx.userId, paymentMethod: "cod", paymentStatus: "pay_on_delivery", subtotalMinor: 20_000, discountMinor: 2000, taxMinor: 900, totalMinor: 18_900 });
    expect((await createManualOrder(db, s.ctx, s.store.id, input)).order.id).toBe(m.order.id); // same key = same order
    expect(await onHand(s)).toBe(1);
    expect(await usedCount(d.id)).toBe(1);
    await expect(createManualOrder(db, s.ctx, s.store.id, { ...input, idempotencyKey: key(), couponCode: undefined })).rejects.toMatchObject({ code: "conflict", name: "CartNotOrderableError" }); // only 1 left
    // Money handed over at the counter can be recorded before shipping for a staff-entered order.
    expect((await markCashCollected(db, s.ctx, s.store.id, m.order.id)).paymentStatus).toBe("paid");
    const web = await placeOrder(db, order(s));
    await expect(markCashCollected(db, s.ctx, s.store.id, web.order.id)).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("permissions", () => {
  it("every new action is enforced on the server by role", async () => {
    const s = await shop();
    await updateCommerceSettings(db, s.ctx, s.store.id, { returnWindowDays: 7 });
    const staff = asRole(s.ctx, "staff");
    const analyst = asRole(s.ctx, "analyst");
    const manager = asRole(s.ctx, "manager");
    const forbidden = { code: "forbidden" };
    await expect(createDiscount(db, staff, s.store.id, { code: "STAFF10", type: "fixed", value: 100 })).rejects.toMatchObject(forbidden);
    await expect(listDiscounts(db, staff, s.store.id)).resolves.toEqual([]);
    await expect(listDiscounts(db, analyst, s.store.id)).resolves.toEqual([]);
    await expect(createShippingZone(db, staff, s.store.id, { name: "India", countries: ["IN"] })).rejects.toMatchObject(forbidden);
    await expect(saveTaxRate(db, staff, s.store.id, { country: "GB", label: "VAT", rateBp: 2000 })).rejects.toMatchObject(forbidden);
    await expect(updateCommerceSettings(db, staff, s.store.id, { taxRateBp: 500 })).rejects.toMatchObject(forbidden);
    await expect(createManualOrder(db, analyst, s.store.id, { idempotencyKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], customer: { name: "A B", phone: "+919812345670", marketingConsent: false }, shippingAddress: address })).rejects.toMatchObject(forbidden);
    await expect(createDiscount(db, manager, s.store.id, { code: "MGR10", type: "fixed", value: 100 })).resolves.toBeTruthy();
    const zone = await createShippingZone(db, manager, s.store.id, { name: "India", countries: ["IN"] });
    await expect(deleteShippingZone(db, staff, s.store.id, zone.id)).rejects.toMatchObject(forbidden);
    await deleteShippingZone(db, manager, s.store.id, zone.id);

    const p = await createManualOrder(db, staff, s.store.id, { idempotencyKey: key(), lines: [{ variantId: s.variant.id, quantity: 1 }], customer: { name: "A B", phone: "+919812345671", marketingConsent: false }, shippingAddress: address });
    await deliver({ ...s, ctx: staff }, p.order.id);
    const view = await getOrderByAccessToken(db, s.store.id, p.accessToken);
    const r = await requestReturnByToken(db, s.store.id, p.accessToken, { items: [{ orderItemId: view.items[0]!.orderItemId, quantity: 1 }], reason: "Too small", resolution: "refund", idempotencyKey: key() });
    await expect(decideReturn(db, analyst, s.store.id, r.id, "approved")).rejects.toMatchObject(forbidden);
    await decideReturn(db, staff, s.store.id, r.id, "approved");
    await receiveReturn(db, staff, s.store.id, r.id, [{ returnItemId: r.items[0]!.id, action: "restock" }]);
    // Staff handle the parcel; recording the refund needs orders.refund.
    await expect(refundReturn(db, staff, s.store.id, r.id)).rejects.toMatchObject(forbidden);
    await expect(recordPartialRefund(db, staff, s.store.id, p.order.id, { amountMinor: 100, idempotencyKey: key() })).rejects.toMatchObject(forbidden);
    await expect(addOrderNote(db, analyst, s.store.id, p.order.id, { body: "x" })).rejects.toMatchObject(forbidden);
    await expect(setOrderTags(db, analyst, s.store.id, p.order.id, ["x"])).rejects.toMatchObject(forbidden);
    await expect(refundReturn(db, manager, s.store.id, r.id)).resolves.toMatchObject({ refundMinor: 100_000 });
    await expect(getInvoiceForMerchant(db, analyst, s.store.id, p.order.id)).resolves.toMatchObject({ invoiceNumber: 1 });
  });
});

describe("tenant isolation: another tenant's ids look exactly like missing ones", () => {
  it("for discounts, zones, rates, tax rates, returns, refunds, notes, tags, invoices and manual orders", async () => {
    const a = await shop();
    const b = await shop();
    await updateCommerceSettings(db, a.ctx, a.store.id, { returnWindowDays: 7 });
    const d = await coupon(a);
    const zone = await createShippingZone(db, a.ctx, a.store.id, { name: "India", countries: ["IN"] });
    const rate = await createShippingRate(db, a.ctx, a.store.id, zone.id, { name: "Std", type: "flat", priceMinor: 100 });
    const tax = await saveTaxRate(db, a.ctx, a.store.id, { country: "GB", label: "VAT", rateBp: 2000 });
    const p = await placeOrder(db, order(a, { couponCode: d.code }));
    await deliver(a, p.order.id);
    const view = await getOrderByAccessToken(db, a.store.id, p.accessToken);
    const ret = await requestReturnByToken(db, a.store.id, p.accessToken, { items: [{ orderItemId: view.items[0]!.orderItemId, quantity: 1 }], reason: "Too small", resolution: "refund", idempotencyKey: key() });
    const nf = { code: "not_found" };

    // B's context with A's store id: the store itself is not found.
    await expect(listDiscounts(db, b.ctx, a.store.id)).rejects.toMatchObject(nf);
    await expect(listShippingZones(db, b.ctx, a.store.id)).rejects.toMatchObject(nf);
    await expect(listTaxRates(db, b.ctx, a.store.id)).rejects.toMatchObject(nf);
    await expect(listReturns(db, b.ctx, a.store.id)).rejects.toMatchObject(nf);
    await expect(createManualOrder(db, b.ctx, a.store.id, { idempotencyKey: key(), lines: [{ variantId: a.variant.id, quantity: 1 }], customer: { name: "A B", phone: "+919812345672", marketingConsent: false }, shippingAddress: address })).rejects.toMatchObject(nf);

    // B's own store with A's row ids: each row is not found and nothing changes.
    await expect(getDiscount(db, b.ctx, b.store.id, d.id)).rejects.toMatchObject(nf);
    await expect(updateDiscount(db, b.ctx, b.store.id, d.id, { code: "HACK", type: "fixed", value: 1 })).rejects.toMatchObject(nf);
    await expect(setDiscountEnabled(db, b.ctx, b.store.id, d.id, false)).rejects.toMatchObject(nf);
    await expect(discountUsage(db, b.ctx, b.store.id, d.id)).rejects.toMatchObject(nf);
    await expect(createShippingRate(db, b.ctx, b.store.id, zone.id, { name: "X", type: "flat", priceMinor: 1 })).rejects.toMatchObject(nf);
    await expect(updateShippingRate(db, b.ctx, b.store.id, rate.id, { name: "X", type: "flat", priceMinor: 1 })).rejects.toMatchObject(nf);
    await expect(deleteShippingZone(db, b.ctx, b.store.id, zone.id)).rejects.toMatchObject(nf);
    await expect(deleteTaxRate(db, b.ctx, b.store.id, tax.id)).rejects.toMatchObject(nf);
    await expect(decideReturn(db, b.ctx, b.store.id, ret.id, "approved")).rejects.toMatchObject(nf);
    await expect(receiveReturn(db, b.ctx, b.store.id, ret.id, [{ returnItemId: ret.items[0]!.id, action: "restock" }])).rejects.toMatchObject(nf);
    await expect(refundReturn(db, b.ctx, b.store.id, ret.id)).rejects.toMatchObject(nf);
    await expect(completeExchange(db, b.ctx, b.store.id, ret.id)).rejects.toMatchObject(nf);
    await expect(recordPartialRefund(db, b.ctx, b.store.id, p.order.id, { amountMinor: 1, idempotencyKey: key() })).rejects.toMatchObject(nf);
    await expect(addOrderNote(db, b.ctx, b.store.id, p.order.id, { body: "x" })).rejects.toMatchObject(nf);
    await expect(setOrderTags(db, b.ctx, b.store.id, p.order.id, ["x"])).rejects.toMatchObject(nf);
    await expect(updateTracking(db, b.ctx, b.store.id, p.order.id, { carrier: "x" })).rejects.toMatchObject(nf);
    await expect(getInvoiceForMerchant(db, b.ctx, b.store.id, p.order.id)).rejects.toMatchObject(nf);
    await expect(createReturnForOrder(db, b.ctx, b.store.id, p.order.id, { items: [{ orderItemId: view.items[0]!.orderItemId, quantity: 1 }], reason: "abc", resolution: "refund", idempotencyKey: key() })).rejects.toMatchObject(nf);

    // The public paths: A's token, coupon and delivery method mean nothing in B's store.
    await expect(getInvoiceByAccessToken(db, b.store.id, p.accessToken)).rejects.toMatchObject(nf);
    await expect(requestReturnByToken(db, b.store.id, p.accessToken, { items: [{ orderItemId: view.items[0]!.orderItemId, quantity: 1 }], reason: "abc", resolution: "refund", idempotencyKey: key() })).rejects.toMatchObject(nf);
    const q = await quoteCart(db, b.store.id, [{ variantId: b.variant.id, quantity: 1 }], { couponCode: d.code, shippingOptionId: rate.id, destination: { country: "IN", stateCode: "TN" } });
    expect(q).toMatchObject({ coupon: null, couponError: "This code is not valid.", discountMinor: 0 });
    expect(q.shipping.selectedId).toBe("flat");
    // An item of another order cannot be slipped into a return.
    const mine = await placeOrder(db, order(b));
    await updateCommerceSettings(db, b.ctx, b.store.id, { returnWindowDays: 7 });
    await deliver(b, mine.order.id);
    await expect(requestReturnByToken(db, b.store.id, mine.accessToken, { items: [{ orderItemId: view.items[0]!.orderItemId, quantity: 1 }], reason: "abc", resolution: "refund", idempotencyKey: key() })).rejects.toMatchObject({ code: "validation" });

    // Nothing of A's changed.
    expect((await getDiscount(db, a.ctx, a.store.id, d.id)).enabled).toBe(true);
    expect(await listShippingZones(db, a.ctx, a.store.id)).toHaveLength(1);
    expect(await listTaxRates(db, a.ctx, a.store.id)).toHaveLength(1);
    expect((await listReturns(db, a.ctx, a.store.id))[0]).toMatchObject({ id: ret.id, status: "requested" });
    expect((await getOrder(db, a.ctx, a.store.id, p.order.id)).order).toMatchObject({ refundedMinor: 0, tags: [] });
    void confirmOnlinePayment;
    void fakePaymentProvider;
  });
});
