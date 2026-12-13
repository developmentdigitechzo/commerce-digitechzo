import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { orders, stores, storeCustomers, payments } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { createProduct, createVariant } from "@/server/modules/catalogue";
import { quoteCart } from "@/server/modules/order-quote";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { advanceOrderStatus, cancelOrder, getOrderForBuyer, listOrders, placeOrder, recordRefund } from "@/server/modules/orders";
import { confirmOnlinePayment } from "@/server/modules/order-payments";
import { fakePaymentProvider } from "@/server/payments";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
const profile = { name: "Regress Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
let n = 0;
const address = { line1: "12 Test Street", city: "Pune", postalCode: "411001", country: "IN" };

async function shop(o: { stock?: number; price?: number; online?: boolean } = {}) {
  const ctx = await makeTenant(db, "rg");
  const store = await createNativeStore(db, ctx, profile);
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: o.online ?? false });
  const product = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: o.price ?? 1000, status: "active" });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `RG-${++n}`, title: "Default", initialStock: o.stock ?? 10 });
  return { ctx, store, product, variant };
}
type S = Awaited<ReturnType<typeof shop>>;
const mk = (s: S, over: Record<string, unknown> = {}) => ({
  storeId: s.store.id,
  idempotencyKey: `k-${++n}-${Math.random().toString(36).slice(2)}`,
  lines: [{ variantId: s.variant.id, quantity: 1 }],
  customer: { name: "Buyer Name", email: `b${++n}@example.test` },
  shippingAddress: address,
  paymentMethod: "cod" as const,
  ...over,
});
const confirm = (s: S, ref: string) =>
  confirmOnlinePayment(db, { storeId: s.store.id, provider: "fake", evidence: fakePaymentProvider.issueConfirmation(ref) });

describe("orders: hunt/review regressions", () => {
  it("marketing consent cannot be switched on for an existing customer by another checkout", async () => {
    const s = await shop();
    await placeOrder(db, mk(s, { customer: { name: "Victim Person", email: "victim@example.test", marketingConsent: false } }));
    await placeOrder(db, mk(s, { customer: { name: "Someone Else", email: "victim@example.test", marketingConsent: true } }));
    const [c] = await db.select().from(storeCustomers).where(and(eq(storeCustomers.storeId, s.store.id), eq(storeCustomers.email, "victim@example.test")));
    expect(c!.marketingConsent).toBe(false);
    expect(c!.consentAt).toBeNull();
  });

  it("consent given at first purchase is still recorded for a brand-new customer", async () => {
    const s = await shop();
    await placeOrder(db, mk(s, { customer: { name: "New Person", email: "new@example.test", marketingConsent: true } }));
    const [c] = await db.select().from(storeCustomers).where(and(eq(storeCustomers.storeId, s.store.id), eq(storeCustomers.email, "new@example.test")));
    expect(c).toMatchObject({ marketingConsent: true });
    expect(c!.consentAt).not.toBeNull();
  });

  it("a shipped online order whose payment is later refunded can still be delivered", async () => {
    const s = await shop({ online: true });
    const placed = await placeOrder(db, mk(s, { paymentMethod: "online" }));
    await confirm(s, placed.payment.providerReference!);
    for (const st of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, placed.order.id, st);
    await recordRefund(db, s.ctx, s.store.id, placed.order.id);
    await expect(advanceOrderStatus(db, s.ctx, s.store.id, placed.order.id, "delivered")).resolves.toMatchObject({ status: "delivered" });
  });

  it("an unpaid online order still cannot be worked on", async () => {
    const s = await shop({ online: true });
    const placed = await placeOrder(db, mk(s, { paymentMethod: "online" }));
    await expect(advanceOrderStatus(db, s.ctx, s.store.id, placed.order.id, "confirmed")).rejects.toThrow(/not been paid/);
  });

  it("money that arrives after a cancel is recorded as paid, the order stays cancelled, and it can be refunded", async () => {
    const s = await shop({ online: true });
    const placed = await placeOrder(db, mk(s, { paymentMethod: "online" }));
    await cancelOrder(db, s.ctx, s.store.id, placed.order.id);
    const r = await confirm(s, placed.payment.providerReference!);
    expect(r).toMatchObject({ outcome: "paid" });
    const [o] = await db.select().from(orders).where(eq(orders.id, placed.order.id));
    expect(o).toMatchObject({ status: "cancelled", paymentStatus: "paid" });
    const [p] = await db.select().from(payments).where(eq(payments.orderId, placed.order.id));
    expect(p!.status).toBe("paid");
    // Replaying the same confirmation changes nothing.
    await expect(confirm(s, placed.payment.providerReference!)).resolves.toMatchObject({ outcome: "already_processed" });
    await expect(recordRefund(db, s.ctx, s.store.id, placed.order.id)).resolves.toMatchObject({ paymentStatus: "refunded" });
  });

  it("cancel and a paid confirmation racing each other never produce a raw error and end consistent", async () => {
    const s = await shop({ online: true, stock: 20 });
    const placed = await Promise.all(Array.from({ length: 8 }, () => placeOrder(db, mk(s, { paymentMethod: "online" }))));
    const res = await Promise.allSettled(
      placed.flatMap((p) => [cancelOrder(db, s.ctx, s.store.id, p.order.id), confirm(s, p.payment.providerReference!)]),
    );
    for (const r of res) if (r.status === "rejected") expect(String(r.reason?.message ?? r.reason)).not.toMatch(/deadlock/i);
    for (const p of placed) {
      const [o] = await db.select().from(orders).where(eq(orders.id, p.order.id));
      expect(["cancelled", "placed"]).toContain(o!.status);
    }
  });

  it("control characters in free text are a validation error, not a database error", async () => {
    const s = await shop();
    const NUL = "a\u0000b";
    await expect(placeOrder(db, mk(s, { shippingAddress: { ...address, line2: NUL } }))).rejects.toMatchObject({ code: "validation" });
    await expect(placeOrder(db, mk(s, { shippingAddress: { ...address, state: NUL } }))).rejects.toMatchObject({ code: "validation" });
    const placed = await placeOrder(db, mk(s));
    await expect(cancelOrder(db, s.ctx, s.store.id, placed.order.id, { reason: NUL })).rejects.toMatchObject({ code: "validation" });
    await expect(listOrders(db, s.ctx, s.store.id, { q: NUL })).rejects.toMatchObject({ code: "validation" });
  });

  it("a zero-priced variant is not orderable even by id", async () => {
    const s = await shop({ price: 1000 });
    const free = await createProduct(db, s.ctx, s.store.id, { name: "Freebie", basePriceMinor: 0, status: "active" });
    const { variant } = await createVariant(db, s.ctx, s.store.id, free.id, { sku: `FREE-${++n}`, title: "Default", initialStock: 3 });
    const q = await quoteCart(db, s.store.id, [{ variantId: variant.id, quantity: 1 }]);
    expect(q.orderable).toBe(false);
    await expect(placeOrder(db, mk(s, { lines: [{ variantId: variant.id, quantity: 1 }] }))).rejects.toThrow();
  });

  it("the buyer view never exposes SKUs", async () => {
    const s = await shop();
    const email = "buyer-sku@example.test";
    const placed = await placeOrder(db, mk(s, { customer: { name: "Buyer Name", email } }));
    const view = await getOrderForBuyer(db, s.store.id, placed.order.orderNumber, email);
    expect(JSON.stringify(view)).not.toContain("variantSku");
  });
});

describe("quality standard follow-ups", () => {
  it("the fake payment provider needs an explicit flag outside tests, and never runs in production", async () => {
    const { fakeProviderAvailable } = await import("@/server/payments/fake");
    expect(fakeProviderAvailable()).toBe(true); // vitest runs with NODE_ENV=test
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_FAKE_PAYMENTS", "");
    expect(fakeProviderAvailable()).toBe(false);
    vi.stubEnv("ALLOW_FAKE_PAYMENTS", "true");
    expect(fakeProviderAvailable()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(fakeProviderAvailable()).toBe(false);
    vi.unstubAllEnvs();
  });

  it("buyer order lookup accepts a phone number with or without the leading plus", async () => {
    const s = await shop();
    const phone = "+919876543210";
    const r = await placeOrder(db, mk(s, { customer: { name: "Plus Buyer", phone } }));
    const num = r.order.orderNumber;
    expect((await getOrderForBuyer(db, s.store.id, num, phone)).orderNumber).toBe(num);
    expect((await getOrderForBuyer(db, s.store.id, num, "919876543210")).orderNumber).toBe(num);
    await expect(getOrderForBuyer(db, s.store.id, num, "+919876543211")).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("setActiveStore defence in depth", () => {
  it("refuses a store from another tenant even if the caller forgot to check", async () => {
    const { setActiveStore, signUp } = await import("@/server/modules/accounts");
    const a = await shop();
    const b = await shop();
    void signUp;
    const { sessions: sessionsTable } = await import("@/server/db/schema");
    const sid = `sess-${++n}`;
    const user = a.ctx.userId;
    await db.insert(sessionsTable).values({ id: sid, userId: user, activeTenantId: a.ctx.tenantId, expiresAt: new Date(Date.now() + 3600_000) });
    await expect(setActiveStore(db, sid, b.store.id)).rejects.toMatchObject({ code: "not_found" });
    await setActiveStore(db, sid, a.store.id);
    const [row] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, sid));
    expect(row!.activeStoreId).toBe(a.store.id);
  });
});

describe("refunds need the refund permission", () => {
  it("staff can work orders but cannot record a refund; a manager can", async () => {
    const s = await shop({ online: true });
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }]);
    const r = await placeOrder(db, mk(s, { paymentMethod: "online", expectedTotalMinor: q.totalMinor }));
    await confirm(s, r.payment!.providerReference!);
    const staff = { ...s.ctx, role: "staff" as const };
    await expect(recordRefund(db, staff, s.store.id, r.order.id)).rejects.toMatchObject({ code: "forbidden" });
    const manager = { ...s.ctx, role: "manager" as const };
    expect((await recordRefund(db, manager, s.store.id, r.order.id)).paymentStatus).toBe("refunded");
  });
});
