/**
 * A4 / D-03: the buyer's order link is an unguessable token (hash stored, constant-time compare, no
 * enumeration, rate limited, fallback shows no personal data). And the unpaid-order expiry job: bounded,
 * idempotent, releases stock exactly once, never touches COD, never reopens an order a late payment hits.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { inventoryLevels, orders, stockMovements, stores } from "@/server/db/schema";
import { createNativeStore, getStore } from "@/server/modules/stores";
import { applyStockDelta, createProduct, createVariant } from "@/server/modules/catalogue";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { confirmOnlinePayment } from "@/server/modules/order-payments";
import { expireUnpaidOrders } from "@/server/modules/order-expiry";
import { PAYMENT_EXPIRED_REASON } from "@/server/modules/order-core";
import { getOrderByAccessToken, getOrderForBuyer, placeOrder, recordRefund, toLimitedBuyerView } from "@/server/modules/orders";
import { fakePaymentProvider } from "@/server/payments";
import { runWorkerTick } from "@/server/worker/tick";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
let ip = "10.2.0.1";
let ipN = 0;
const newIp = () => (ip = `10.2.${Math.floor(++ipN / 250)}.${ipN % 250}`);
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": ip }) }));
vi.mock("@/server/db/client", () => ({ getDb: async () => db }));
const actions = () => import("@/server/actions/checkout");

beforeAll(async () => {
  db = await freshDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
  newIp();
});

const profile = { name: "Token Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
const address = { line1: "77 Private Lane", city: "Pune", postalCode: "411001", country: "IN" };
let n = 0;
const MIN = 60_000;

async function shop(o: { stock?: number; expiry?: number | null } = {}) {
  const ctx = await makeTenant(db, "tk");
  const store = await createNativeStore(db, ctx, profile);
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: true, ...(o.expiry !== undefined ? { unpaidOrderExpiryMinutes: o.expiry } : {}) });
  const product = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: 1000, status: "active" });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `TK-${++n}`, title: "Default", initialStock: o.stock ?? 10 });
  const slug = (await getStore(db, ctx, store.id)).slug!;
  return { ctx, store, variant, slug };
}
type S = Awaited<ReturnType<typeof shop>>;
const mk = (s: S, over: Record<string, unknown> = {}) => ({
  storeId: s.store.id,
  idempotencyKey: `k-${++n}-${Math.random().toString(36).slice(2)}`,
  lines: [{ variantId: s.variant.id, quantity: 1 }],
  customer: { name: "Secret Buyer", email: `sb${++n}@example.test` },
  shippingAddress: address,
  paymentMethod: "online" as const,
  ...over,
});
const onHand = async (s: S) => (await db.select().from(inventoryLevels).where(eq(inventoryLevels.variantId, s.variant.id)))[0]!.onHand;
const row = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0]!;
const pay = (s: S, ref: string) => confirmOnlinePayment(db, { storeId: s.store.id, provider: "fake", evidence: fakePaymentProvider.issueConfirmation(ref) });
const NF = { code: "not_found" };

describe("order access token", () => {
  it("is random, long, shown once, and only its hash is stored", async () => {
    const s = await shop();
    const a = await placeOrder(db, mk(s));
    const b = await placeOrder(db, mk(s));
    expect(a.accessToken).toMatch(/^[A-Za-z0-9_-]{32}$/); // 24 random bytes = 192 bits
    expect(a.accessToken).not.toBe(b.accessToken);
    const stored = await row(a.order.id);
    expect(stored.accessTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(a.accessToken);
    expect(a.order.accessTokenHash).toBe(stored.accessTokenHash);
  });

  it("opens the buyer's own order, and refreshing (reading again) keeps working", async () => {
    const s = await shop();
    const a = await placeOrder(db, mk(s));
    const v1 = await getOrderByAccessToken(db, s.store.id, a.accessToken);
    const v2 = await getOrderByAccessToken(db, s.store.id, a.accessToken);
    expect(v1).toMatchObject({ orderNumber: a.order.orderNumber, contactName: "Secret Buyer", paymentStatus: "awaiting_payment" });
    expect(v1.shippingAddress.line1).toBe(address.line1);
    expect(v2.orderNumber).toBe(v1.orderNumber);
    expect(v1.paymentDeadline!.getTime()).toBe(a.order.placedAt.getTime() + 30 * MIN); // default window, shown to the buyer
  });

  it("wrong, missing, malformed, other-store and other-tenant tokens are all the same not_found", async () => {
    const s = await shop();
    const other = await shop();
    const a = await placeOrder(db, mk(s));
    const flip = (t: string) => t.slice(0, -1) + (t.endsWith("A") ? "B" : "A");
    const attempts = [
      flip(a.accessToken),
      "",
      "short",
      "A".repeat(32),
      `${a.accessToken}x`,
      a.accessToken.toLowerCase() === a.accessToken ? a.accessToken.toUpperCase() : a.accessToken.toLowerCase(),
      "' or 1=1 --".padEnd(32, "x"),
    ];
    const messages = new Set<string>();
    for (const t of attempts) {
      const err = await getOrderByAccessToken(db, s.store.id, t).catch((e) => e);
      expect(err).toMatchObject(NF);
      messages.add(err.message);
    }
    // The right token on another store (other tenant) and a bad store id: same answer.
    for (const store of [other.store.id, "not-a-uuid", "00000000-0000-4000-8000-000000000000"]) {
      const err = await getOrderByAccessToken(db, store, a.accessToken).catch((e) => e);
      expect(err).toMatchObject(NF);
      messages.add(err.message);
    }
    expect(messages.size).toBe(1);
  });

  it("a replay of the same checkout does not rotate the token: the first link keeps working", async () => {
    const s = await shop();
    const input = mk(s);
    const first = await placeOrder(db, input);
    const again = await placeOrder(db, input);
    expect(again.replayed).toBe(true);
    expect(again.accessToken).toBe(""); // the raw token is never stored, so a replay cannot return it
    expect((await getOrderByAccessToken(db, s.store.id, first.accessToken)).orderNumber).toBe(first.order.orderNumber);
    await expect(getOrderByAccessToken(db, s.store.id, "")).rejects.toMatchObject(NF);
  });

  it("the public action: same answer for miss and other store, rate limited, token never echoed", async () => {
    const { placeOrderAction, lookupOrderByTokenAction } = await actions();
    const s = await shop();
    const other = await shop();
    const placed = await placeOrderAction({
      slug: s.slug,
      idempotencyKey: `co_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`,
      lines: [{ variantId: s.variant.id, quantity: 1 }],
      paymentMethod: "online",
      customer: { name: "Secret Buyer", email: `pa${++n}@example.test`, marketingConsent: false },
      shippingAddress: address,
    });
    if (!placed.ok) throw new Error(placed.message);
    const token = placed.data.accessToken;
    const hit = await lookupOrderByTokenAction({ slug: s.slug, token });
    expect(hit).toMatchObject({ ok: true, data: { contactName: "Secret Buyer", paymentStatus: "awaiting_payment" } });
    const miss = await lookupOrderByTokenAction({ slug: s.slug, token: "Z".repeat(32) });
    const foreign = await lookupOrderByTokenAction({ slug: other.slug, token });
    const garbage = await lookupOrderByTokenAction({ slug: s.slug, token: "x" });
    const nostore = await lookupOrderByTokenAction({ slug: "no-such-store", token });
    expect(miss).toMatchObject({ ok: false, code: "not_found" });
    expect(foreign).toEqual(miss);
    expect(garbage).toEqual(miss);
    expect(nostore).toEqual(miss);
    expect(JSON.stringify(miss)).not.toContain(token);
    // 30 burst per IP, then limited.
    newIp();
    const rs = [];
    for (let i = 0; i < 33; i++) rs.push(await lookupOrderByTokenAction({ slug: s.slug, token: "Y".repeat(32) }));
    expect(rs.slice(0, 30).every((r) => !r.ok && r.code === "not_found")).toBe(true);
    expect(rs.slice(30).every((r) => !r.ok && r.code === "rate_limited")).toBe(true);
  });

  it("the guessable fallback shows no name or address, answers identically on a miss, and is rate limited", async () => {
    const { placeOrderAction, lookupOrderAction } = await actions();
    const s = await shop();
    const email = `fb${++n}@example.test`;
    const placed = await placeOrderAction({
      slug: s.slug,
      idempotencyKey: `co_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`,
      lines: [{ variantId: s.variant.id, quantity: 1 }],
      paymentMethod: "online",
      customer: { name: "Secret Buyer", email, marketingConsent: false },
      shippingAddress: address,
    });
    if (!placed.ok) throw new Error(placed.message);
    const hit = await lookupOrderAction({ slug: s.slug, orderNumber: placed.data.orderNumber, proof: email });
    expect(hit).toMatchObject({ ok: true, data: { orderNumber: placed.data.orderNumber, contactName: null, shippingAddress: null } });
    const json = JSON.stringify(hit);
    for (const pii of ["Secret Buyer", "77 Private Lane", "411001", email]) expect(json).not.toContain(pii);
    expect(json).not.toContain(placed.data.accessToken);
    const m1 = await lookupOrderAction({ slug: s.slug, orderNumber: placed.data.orderNumber, proof: "wrong@example.test" });
    const m2 = await lookupOrderAction({ slug: s.slug, orderNumber: 999999, proof: email });
    expect(m1).toEqual(m2);
    expect(m1).toMatchObject({ ok: false, code: "not_found" });
    newIp();
    const rs = [];
    for (let i = 0; i < 12; i++) rs.push(await lookupOrderAction({ slug: s.slug, orderNumber: 1001, proof: "x@example.test" }));
    expect(rs.slice(10).every((r) => !r.ok && r.code === "rate_limited")).toBe(true);
  });

  it("toLimitedBuyerView drops personal fields", async () => {
    const s = await shop();
    const a = await placeOrder(db, mk(s));
    const v = toLimitedBuyerView(await getOrderForBuyer(db, s.store.id, a.order.orderNumber, a.order.contactEmail!));
    expect(Object.keys(v)).not.toContain("contactName");
    expect(Object.keys(v)).not.toContain("shippingAddress");
  });
});

describe("unpaid online order expiry", () => {
  it("cancels at the window boundary, returns stock exactly once, and is idempotent", async () => {
    const s = await shop({ stock: 5 });
    const a = await placeOrder(db, mk(s, { lines: [{ variantId: s.variant.id, quantity: 2 }] }));
    expect(await onHand(s)).toBe(3);
    const t0 = a.order.placedAt.getTime();

    await expireUnpaidOrders(db, { now: new Date(t0 + 30 * MIN - 1) }); // one millisecond early: this order is not due
    expect((await row(a.order.id)).status).toBe("placed");
    expect(await onHand(s)).toBe(3);

    const due = await expireUnpaidOrders(db, { now: new Date(t0 + 30 * MIN) });
    expect(due.expired).toBeGreaterThanOrEqual(1);
    const o = await row(a.order.id);
    expect(o).toMatchObject({ status: "cancelled", paymentStatus: "cancelled", cancelReason: PAYMENT_EXPIRED_REASON });
    expect(o.restockedAt).not.toBeNull();
    expect(await onHand(s)).toBe(5);

    // Running again changes nothing.
    await expireUnpaidOrders(db, { now: new Date(t0 + 90 * MIN) });
    expect(await onHand(s)).toBe(5);
    const releases = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, s.variant.id), eq(stockMovements.reason, "returned")));
    expect(releases).toHaveLength(1);
    expect(releases[0]!.idempotencyKey).toBe(`order-restock:${a.order.id}:${s.variant.id}`);

    // The buyer sees an expired order, not a vague cancellation.
    const view = await getOrderByAccessToken(db, s.store.id, a.accessToken);
    expect(view).toMatchObject({ status: "cancelled", paymentExpired: true, paymentDeadline: null });
  });

  it("concurrent passes release stock exactly once", async () => {
    const s = await shop({ stock: 10 });
    const placed = await Promise.all(Array.from({ length: 4 }, () => placeOrder(db, mk(s))));
    expect(await onHand(s)).toBe(6);
    const now = new Date(Math.max(...placed.map((p) => p.order.placedAt.getTime())) + 31 * MIN);
    await Promise.all(Array.from({ length: 4 }, () => expireUnpaidOrders(db, { now })));
    expect(await onHand(s)).toBe(10);
    const movements = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, s.variant.id), eq(stockMovements.reason, "returned")));
    expect(movements).toHaveLength(4);
    for (const p of placed) expect((await row(p.order.id)).status).toBe("cancelled");
  });

  it("never touches cash on delivery, paid, or already-cancelled orders", async () => {
    const s = await shop({ stock: 10 });
    const cod = await placeOrder(db, mk(s, { paymentMethod: "cod" }));
    const paid = await placeOrder(db, mk(s));
    await pay(s, paid.payment.providerReference!);
    const far = new Date(Date.now() + 365 * 24 * 60 * MIN);
    await expireUnpaidOrders(db, { now: far });
    expect(await row(cod.order.id)).toMatchObject({ status: "placed", paymentStatus: "pay_on_delivery" });
    expect(await row(paid.order.id)).toMatchObject({ status: "placed", paymentStatus: "paid" });
    expect(await onHand(s)).toBe(8);
  });

  it("uses the store's own window, else the platform default (env), within bounds", async () => {
    const long = await shop({ expiry: 120 });
    const dflt = await shop();
    const a = await placeOrder(db, mk(long));
    const b = await placeOrder(db, mk(dflt));
    const t0 = Math.max(a.order.placedAt.getTime(), b.order.placedAt.getTime());
    await expireUnpaidOrders(db, { now: new Date(t0 + 60 * MIN) });
    expect((await row(a.order.id)).status).toBe("placed"); // 120-minute store
    expect((await row(b.order.id)).status).toBe("cancelled"); // 30-minute default
    // A platform default passed by the worker (from the env) applies to stores without their own value.
    const c = await placeOrder(db, mk(dflt));
    await expireUnpaidOrders(db, { now: new Date(c.order.placedAt.getTime() + 61 * MIN), defaultMinutes: 90 });
    expect((await row(c.order.id)).status).toBe("placed");
    await expireUnpaidOrders(db, { now: new Date(c.order.placedAt.getTime() + 91 * MIN), defaultMinutes: 90 });
    expect((await row(c.order.id)).status).toBe("cancelled");
    await expireUnpaidOrders(db, { now: new Date(a.order.placedAt.getTime() + 121 * MIN) });
    expect((await row(a.order.id)).status).toBe("cancelled");
  });

  it("platform default comes from ORDER_PAYMENT_EXPIRY_MINUTES, clamped; settings validate the range", async () => {
    const { platformExpiryMinutes } = await import("@/server/modules/order-settings");
    expect(platformExpiryMinutes({})).toBe(30);
    expect(platformExpiryMinutes({ ORDER_PAYMENT_EXPIRY_MINUTES: "45" })).toBe(45);
    expect(platformExpiryMinutes({ ORDER_PAYMENT_EXPIRY_MINUTES: "1" })).toBe(5);
    expect(platformExpiryMinutes({ ORDER_PAYMENT_EXPIRY_MINUTES: "99999999" })).toBe(10_080);
    expect(platformExpiryMinutes({ ORDER_PAYMENT_EXPIRY_MINUTES: "abc" })).toBe(30);
    const s = await shop();
    await expect(updateCommerceSettings(db, s.ctx, s.store.id, { unpaidOrderExpiryMinutes: 1 })).rejects.toMatchObject({ code: "validation" });
    await expect(updateCommerceSettings(db, s.ctx, s.store.id, { unpaidOrderExpiryMinutes: 10_081 })).rejects.toMatchObject({ code: "validation" });
    await expect(updateCommerceSettings(db, s.ctx, s.store.id, { unpaidOrderExpiryMinutes: 60 })).resolves.toMatchObject({ unpaidOrderExpiryMinutes: 60 });
    await expect(updateCommerceSettings(db, s.ctx, s.store.id, { unpaidOrderExpiryMinutes: null })).resolves.toMatchObject({ unpaidOrderExpiryMinutes: null });
  });

  it("another tenant cannot change this store's window (foreign id reads as not_found)", async () => {
    const a = await shop();
    const b = await shop();
    await expect(updateCommerceSettings(db, b.ctx, a.store.id, { unpaidOrderExpiryMinutes: 10 })).rejects.toMatchObject(NF);
  });

  it("a payment that arrives after expiry is recorded, flagged, and never reopens the order", async () => {
    const s = await shop({ stock: 5 });
    const a = await placeOrder(db, mk(s));
    await expireUnpaidOrders(db, { now: new Date(a.order.placedAt.getTime() + 31 * MIN) });
    expect(await onHand(s)).toBe(5);

    const r = await pay(s, a.payment.providerReference!);
    expect(r.outcome).toBe("paid");
    const o = await row(a.order.id);
    expect(o).toMatchObject({ status: "cancelled", paymentStatus: "paid", attentionReason: "paid_after_expiry" });
    expect(await onHand(s)).toBe(5); // stock stays released: nothing is resurrected
    const view = await getOrderByAccessToken(db, s.store.id, a.accessToken);
    expect(view).toMatchObject({ status: "cancelled", paymentStatus: "paid", attention: "paid_after_expiry" });
    // Replay is a no-op, and the merchant can resolve it by recording the refund.
    await expect(pay(s, a.payment.providerReference!)).resolves.toMatchObject({ outcome: "already_processed" });
    await expect(recordRefund(db, s.ctx, s.store.id, a.order.id)).resolves.toMatchObject({ paymentStatus: "refunded", attentionReason: null });
    // Expiry never looks at it again.
    await expireUnpaidOrders(db, { now: new Date(Date.now() + 999 * MIN) });
    expect(await onHand(s)).toBe(5);
  });

  it("a payment that arrives in time wins over the expiry pass", async () => {
    const s = await shop({ stock: 5 });
    const a = await placeOrder(db, mk(s));
    await pay(s, a.payment.providerReference!);
    const r = await expireUnpaidOrders(db, { now: new Date(a.order.placedAt.getTime() + 600 * MIN) });
    expect(r.expired).toBe(0);
    expect(await row(a.order.id)).toMatchObject({ status: "placed", paymentStatus: "paid" });
  });

  it("is bounded per pass and stops when asked", async () => {
    const s = await shop({ stock: 20 });
    const placed = [];
    for (let i = 0; i < 5; i++) placed.push(await placeOrder(db, mk(s)));
    const now = new Date(Date.now() + 40 * MIN);
    const first = await expireUnpaidOrders(db, { now, limit: 2 });
    expect(first.scanned).toBe(2);
    expect(first.expired).toBe(2);
    const stopped = await expireUnpaidOrders(db, { now, limit: 100, shouldStop: () => true });
    expect(stopped.expired).toBe(0);
    const rest = await expireUnpaidOrders(db, { now, limit: 100 });
    expect(rest.expired).toBe(3);
    expect(await onHand(s)).toBe(20);
  });

  it("the worker tick runs it and reports it; a limit of 0 turns the step off", async () => {
    const s = await shop({ stock: 5 });
    const a = await placeOrder(db, mk(s));
    const later = new Date(a.order.placedAt.getTime() + 31 * MIN);
    const off = await runWorkerTick(db, { now: later, expireOrdersLimit: 0 });
    expect(off.expiredOrders).toBeNull();
    expect((await row(a.order.id)).status).toBe("placed");
    const on = await runWorkerTick(db, { now: later });
    expect(on.expiredOrders?.expired).toBeGreaterThanOrEqual(1);
    expect((await row(a.order.id)).status).toBe("cancelled");
    expect(await onHand(s)).toBe(5);
  });
});

describe("stock ledger idempotency key", () => {
  it("the same key never applies twice", async () => {
    const s = await shop({ stock: 5 });
    const scope = { tenantId: s.ctx.tenantId, storeId: s.store.id, variantId: s.variant.id, delta: 2, reason: "returned" as const, actorType: "system" as const };
    await db.transaction((tx) => applyStockDelta(tx as unknown as Db, { ...scope, idempotencyKey: "same-key" }));
    await db.transaction((tx) => applyStockDelta(tx as unknown as Db, { ...scope, idempotencyKey: "same-key" }));
    expect(await onHand(s)).toBe(7);
    // Keys are per store: another store may reuse the text.
    const other = await shop({ stock: 5 });
    await db.transaction((tx) =>
      applyStockDelta(tx as unknown as Db, { ...scope, tenantId: other.ctx.tenantId, storeId: other.store.id, variantId: other.variant.id, idempotencyKey: "same-key" }),
    );
    expect(await onHand(other)).toBe(7);
  });
});
