/**
 * M6b: publish checklist truthfulness, the shipping/tax review confirmation, and the PUBLIC checkout
 * server actions (rate limits, payload bounds, store derived from the slug, safe errors).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, orders, storeCommerceReviews, storePages, stores, type Role } from "@/server/db/schema";
import { createNativeStore, getStore, loadPublishReadiness, nativeStoreChecklist, publishBlockers, publishStore } from "@/server/modules/stores";
import { createProduct, createVariant } from "@/server/modules/catalogue";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { confirmShippingTaxReview, getCommerceReview } from "@/server/modules/commerce-review";
import { updateStorePage } from "@/server/modules/storefront-admin";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
let ip = "10.0.0.1";
let ipN = 1;
const newIp = () => (ip = `10.1.${Math.floor(++ipN / 250)}.${ipN % 250}`);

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

const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
let n = 0;

async function shop(opts: { active?: boolean; cod?: boolean; online?: boolean; stock?: number } = {}) {
  const ctx = await makeTenant(db, "chk");
  const store = await createNativeStore(db, ctx, profile);
  if (opts.active ?? true) await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: opts.cod ?? true, onlinePaymentEnabled: opts.online ?? false });
  const product = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: 49900, status: "active" });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `SC-${++n}`, title: "Default", initialStock: opts.stock ?? 10 });
  const slug = (await getStore(db, ctx, store.id)).slug!;
  return { ctx, store, variant, slug };
}
type Shop = Awaited<ReturnType<typeof shop>>;

const details = (over: Record<string, unknown> = {}) => ({
  customer: { name: "Asha Buyer", email: `asha${++n}@example.test`, marketingConsent: false },
  shippingAddress: { line1: "12 Test Street", city: "Pune", postalCode: "411001", country: "IN" },
  ...over,
});
const placeInput = (s: Shop, over: Record<string, unknown> = {}) => ({
  slug: s.slug,
  idempotencyKey: `co_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`,
  lines: [{ variantId: s.variant.id, quantity: 1 }],
  paymentMethod: "cod" as const,
  ...details(),
  ...over,
});

describe("publish checklist is derived from persisted facts", () => {
  it("payments, shipping/tax and policies only complete after real merchant actions", async () => {
    const ctx = await makeTenant(db, "ck");
    const store = await createNativeStore(db, ctx, profile);
    const state = async () => {
      const s = await getStore(db, ctx, store.id);
      const r = await loadPublishReadiness(db, ctx.tenantId, store.id);
      return Object.fromEntries(nativeStoreChecklist(s, r.catalogReady, r).map((i) => [i.key, i.state]));
    };
    expect(await state()).toMatchObject({ payments: "not_started", shipping_tax: "not_started", policies: "not_started", payments_online: "unavailable" });

    // Turning on COD completes payments; shipping and tax values alone do NOT count as reviewed.
    await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, shippingFlatMinor: 5000, taxRateBp: 1800 });
    expect(await state()).toMatchObject({ payments: "complete", shipping_tax: "not_started" });
    expect(await getCommerceReview(db, ctx, store.id)).toBeNull();

    await confirmShippingTaxReview(db, ctx, store.id);
    expect(await state()).toMatchObject({ shipping_tax: "complete" });
    const audit = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, ctx.tenantId), eq(auditLogs.action, "commerce_settings.shipping_tax_reviewed")));
    expect(audit).toHaveLength(1);

    // Policies: template text cannot be published, so "published" really means the merchant wrote the page.
    const pages = await db.select().from(storePages).where(eq(storePages.storeId, store.id));
    for (const slug of ["returns", "privacy", "terms"]) {
      const p = pages.find((x) => x.slug === slug)!;
      await expect(updateStorePage(db, ctx, store.id, p.id, { title: p.title, body: p.body, published: true })).rejects.toMatchObject({ code: "validation" });
    }
    expect((await state()).policies).toBe("not_started");
    for (const slug of ["returns", "privacy"]) {
      const p = pages.find((x) => x.slug === slug)!;
      await updateStorePage(db, ctx, store.id, p.id, { title: p.title, body: "Our own wording.", published: true });
    }
    expect((await state()).policies).toBe("not_started"); // two of three is not enough
    const terms = pages.find((x) => x.slug === "terms")!;
    await updateStorePage(db, ctx, store.id, terms.id, { title: terms.title, body: "Our own terms.", published: true });
    expect((await state()).policies).toBe("complete");
  });

  it("publish stays blocked until everything required is real, and the online provider never blocks or completes", async () => {
    const ctx = await makeTenant(db, "ck2");
    const store = await createNativeStore(db, ctx, profile);
    const product = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: 1000, status: "active" });
    void product;
    await expect(publishStore(db, ctx, store.id)).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("Payments") });

    await updateCommerceSettings(db, ctx, store.id, { codEnabled: true });
    await confirmShippingTaxReview(db, ctx, store.id);
    const pages = await db.select().from(storePages).where(eq(storePages.storeId, store.id));
    for (const slug of ["returns", "privacy"]) {
      const p = pages.find((x) => x.slug === slug)!;
      await updateStorePage(db, ctx, store.id, p.id, { title: p.title, body: "Own words.", published: true });
    }
    // Still blocked by terms; the optional online-provider item is never listed as a blocker.
    let r = await loadPublishReadiness(db, ctx.tenantId, store.id);
    expect(publishBlockers(await getStore(db, ctx, store.id), r.catalogReady, r).map((b) => b.key)).toEqual(["policies"]);
    const terms = pages.find((x) => x.slug === "terms")!;
    await updateStorePage(db, ctx, store.id, terms.id, { title: terms.title, body: "Own terms.", published: true });
    r = await loadPublishReadiness(db, ctx.tenantId, store.id);
    expect(publishBlockers(await getStore(db, ctx, store.id), r.catalogReady, r)).toEqual([]);
    const published = await publishStore(db, ctx, store.id);
    expect(published.status).toBe("active");
    expect(nativeStoreChecklist(published, true, r).find((i) => i.key === "payments_online")).toMatchObject({ state: "unavailable", required: false });
  });

  it("an online flag in the database does not count as a working payment method without a provider", async () => {
    const s = await shop({ cod: false });
    const { storeCommerceSettings } = await import("@/server/db/schema");
    await db.update(storeCommerceSettings).set({ onlinePaymentEnabled: true }).where(eq(storeCommerceSettings.storeId, s.store.id));
    expect((await loadPublishReadiness(db, s.ctx.tenantId, s.store.id)).paymentsReady).toBe(true); // dev: fake provider exists
    vi.stubEnv("NODE_ENV", "production");
    expect((await loadPublishReadiness(db, s.ctx.tenantId, s.store.id)).paymentsReady).toBe(false);
  });
});

describe("shipping/tax review: permissions and tenant isolation", () => {
  it("needs store.update; another tenant's store behaves like a missing one and nothing is written", async () => {
    const a = await shop();
    const b = await shop();
    for (const role of ["staff", "analyst"] as const) {
      await expect(confirmShippingTaxReview(db, asRole(a.ctx, role), a.store.id)).rejects.toMatchObject({ code: "forbidden" });
    }
    for (const role of ["owner", "admin", "manager"] as const) {
      await expect(confirmShippingTaxReview(db, asRole(a.ctx, role), a.store.id)).resolves.toMatchObject({ storeId: a.store.id });
    }
    // Tenant A cannot confirm or read tenant B's review.
    await expect(confirmShippingTaxReview(db, a.ctx, b.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getCommerceReview(db, a.ctx, b.store.id)).rejects.toMatchObject({ code: "not_found" });
    expect(await db.select().from(storeCommerceReviews).where(eq(storeCommerceReviews.storeId, b.store.id))).toHaveLength(0);
    // Reading needs orders.read (every role has it today) and a non-member role has nothing to see.
    expect((await getCommerceReview(db, asRole(a.ctx, "analyst"), a.store.id))?.storeId).toBe(a.store.id);
    // Idempotent: still one row.
    expect(await db.select().from(storeCommerceReviews).where(eq(storeCommerceReviews.storeId, a.store.id))).toHaveLength(1);
  });
});

describe("public checkout actions", () => {
  it("quote: store comes from the slug, prices from the server, browser-supplied ids and prices are ignored", async () => {
    const { quoteCartAction } = await actions();
    const a = await shop();
    const b = await shop();
    const r = await quoteCartAction({ slug: a.slug, storeId: b.store.id, tenantId: b.ctx.tenantId, lines: [{ variantId: a.variant.id, quantity: 2, unitPriceMinor: 1 }] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.storeId).toBe(a.store.id);
      expect(r.data.subtotalMinor).toBe(99800);
      expect(r.data.paymentMethods).toEqual({ cod: true, online: false });
    }
    // A variant from another tenant's store is "no longer available", never priced.
    const foreign = await quoteCartAction({ slug: a.slug, lines: [{ variantId: b.variant.id, quantity: 1 }] });
    expect(foreign.ok && foreign.data.lines[0]).toMatchObject({ productName: null, unitPriceMinor: null, problem: { code: "unavailable" } });
    expect(await quoteCartAction({ slug: "no-such-store", lines: [{ variantId: a.variant.id, quantity: 1 }] })).toMatchObject({ ok: false, code: "not_found" });
  });

  it("quote: draft stores are not open, and payment methods reflect settings (none on = honest empty list)", async () => {
    const { quoteCartAction } = await actions();
    const draft = await shop({ active: false });
    expect(await quoteCartAction({ slug: draft.slug, lines: [{ variantId: draft.variant.id, quantity: 1 }] })).toMatchObject({ ok: false, code: "unavailable" });
    const none = await shop({ cod: false });
    const r = await quoteCartAction({ slug: none.slug, lines: [{ variantId: none.variant.id, quantity: 1 }] });
    expect(r.ok && r.data.paymentMethods).toEqual({ cod: false, online: false });
  });

  it("bounds payloads before touching the database and returns safe errors", async () => {
    const { quoteCartAction, placeOrderAction, lookupOrderAction } = await actions();
    const s = await shop();
    const line = { variantId: s.variant.id, quantity: 1 };
    const bad = [
      { slug: s.slug, lines: Array.from({ length: 31 }, () => line) },
      { slug: s.slug, lines: [{ ...line, quantity: 21 }] },
      { slug: s.slug, lines: [{ ...line, quantity: 0 }] },
      { slug: s.slug, lines: [{ ...line, quantity: 1.5 }] },
      { slug: s.slug, lines: [] },
      { slug: "x".repeat(200), lines: [line] },
      { slug: s.slug, lines: [{ variantId: "v".repeat(5000), quantity: 1 }] },
      "not an object",
      null,
    ];
    for (const input of bad) {
      newIp();
      expect(await quoteCartAction(input)).toMatchObject({ ok: false, code: "validation" });
    }
    expect(await placeOrderAction(placeInput(s, { customer: { name: "A".repeat(500), email: "a@example.test", marketingConsent: false } }))).toMatchObject({ ok: false, code: "validation" });
    expect(await placeOrderAction(placeInput(s, { idempotencyKey: "short" }))).toMatchObject({ ok: false });
    expect(await lookupOrderAction({ slug: s.slug, orderNumber: 1001, proof: "p".repeat(1000) })).toMatchObject({ ok: false, code: "validation" });
    expect(await orderCount(s)).toBe(0);
  });

  it("rejects NUL and control characters in every public string", async () => {
    const { placeOrderAction, lookupOrderAction, quoteCartAction } = await actions();
    const s = await shop();
    const nul = "A\u0000B";
    for (const over of [
      { customer: { name: nul, email: "a@example.test", marketingConsent: false } },
      { customer: { name: "Asha", email: "a@example.test\n", marketingConsent: false } },
      { shippingAddress: { line1: "12 Test\u0007 Street", city: "Pune", postalCode: "411001", country: "IN" } },
      { idempotencyKey: `co_${nul}12345678` },
    ]) {
      expect(await placeOrderAction(placeInput(s, over))).toMatchObject({ ok: false, code: "validation" });
    }
    expect(await lookupOrderAction({ slug: s.slug, orderNumber: 1001, proof: nul })).toMatchObject({ ok: false, code: "validation" });
    expect(await quoteCartAction({ slug: s.slug, lines: [{ variantId: nul, quantity: 1 }] })).toMatchObject({ ok: false, code: "validation" });
    expect(await orderCount(s)).toBe(0);
  });

  it("place order: idempotent on refresh/double click, fields errors map to form fields", async () => {
    const { placeOrderAction } = await actions();
    const s = await shop();
    const input = placeInput(s);
    const first = await placeOrderAction(input);
    const second = await placeOrderAction(input);
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.data.orderNumber).toBe(first.data.orderNumber);
      expect(first.data).toMatchObject({ paymentMethod: "cod", paymentStatus: "pay_on_delivery", replayed: false });
      expect(second.data.replayed).toBe(true);
    }
    expect(await orderCount(s)).toBe(1);
    const noContact = await placeOrderAction(placeInput(s, { customer: { name: "Asha", marketingConsent: false } }));
    expect(noContact).toMatchObject({ ok: false, code: "validation", fieldErrors: { "customer.email": expect.any(String) } });
    // Payment method the store does not offer is refused server-side even if the browser asks.
    expect(await placeOrderAction(placeInput(s, { paymentMethod: "online" }))).toMatchObject({ ok: false });
    expect(await orderCount(s)).toBe(1);
  });

  it("place order: a changed total returns the fresh quote instead of charging a different amount", async () => {
    const { placeOrderAction } = await actions();
    const s = await shop();
    const r = await placeOrderAction(placeInput(s, { expectedTotalMinor: 12345 }));
    expect(r).toMatchObject({ ok: false, code: "cart_changed" });
    if (!r.ok) expect(r.quote?.totalMinor).toBe(49900);
    const stale = await placeOrderAction(placeInput(s, { lines: [{ variantId: s.variant.id, quantity: 20 }] }));
    expect(stale).toMatchObject({ ok: false, code: "cart_changed" });
    if (!stale.ok) expect(stale.quote?.lines[0]?.problem).toMatchObject({ code: "insufficient_stock", available: 10 });
    expect(await orderCount(s)).toBe(0);
  });

  it("lookup needs the order number AND the buyer's proof; other stores and wrong proofs look the same", async () => {
    const { placeOrderAction, lookupOrderAction } = await actions();
    const a = await shop();
    const b = await shop();
    const input = placeInput(a);
    const placed = await placeOrderAction(input);
    if (!placed.ok) throw new Error("setup");
    const proof = input.customer.email!;
    const ok = await lookupOrderAction({ slug: a.slug, orderNumber: placed.data.orderNumber, proof });
    expect(ok).toMatchObject({ ok: true, data: { orderNumber: placed.data.orderNumber, paymentStatus: "pay_on_delivery", paymentMethod: "cod", testPaymentAvailable: false } });
    const miss = await lookupOrderAction({ slug: a.slug, orderNumber: placed.data.orderNumber, proof: "someone@else.test" });
    const otherStore = await lookupOrderAction({ slug: b.slug, orderNumber: placed.data.orderNumber, proof });
    expect(miss).toMatchObject({ ok: false, code: "not_found" });
    expect(otherStore).toEqual(miss);
  });

  it("order lookups are rate limited per IP", async () => {
    const { lookupOrderAction } = await actions();
    const s = await shop();
    const results = [];
    for (let i = 0; i < 14; i++) results.push(await lookupOrderAction({ slug: s.slug, orderNumber: 1001, proof: "x@example.test" }));
    expect(results.slice(0, 10).every((r) => !r.ok && r.code === "not_found")).toBe(true);
    expect(results.slice(10).every((r) => !r.ok && r.code === "rate_limited")).toBe(true);
    // A different client is not affected.
    newIp();
    expect(await lookupOrderAction({ slug: s.slug, orderNumber: 1001, proof: "x@example.test" })).toMatchObject({ code: "not_found" });
  });

  it("order placing is rate limited per IP", async () => {
    const { placeOrderAction } = await actions();
    const s = await shop({ stock: 100 });
    const results = [];
    for (let i = 0; i < 10; i++) results.push(await placeOrderAction(placeInput(s)));
    expect(results.filter((r) => r.ok)).toHaveLength(8);
    expect(results.slice(8).every((r) => !r.ok && r.code === "rate_limited")).toBe(true);
  });

  it("online order stays 'awaiting payment' until the (dev-only) provider confirmation is verified; never in production", async () => {
    const { placeOrderAction, lookupOrderAction, simulateTestPaymentAction } = await actions();
    const s = await shop({ cod: false, online: true });
    const input = placeInput(s, { paymentMethod: "online" });
    const placed = await placeOrderAction(input);
    if (!placed.ok) throw new Error(`setup: ${placed.message}`);
    expect(placed.data).toMatchObject({ paymentMethod: "online", paymentStatus: "awaiting_payment" });
    const proof = input.customer.email!;
    const view = await lookupOrderAction({ slug: s.slug, orderNumber: placed.data.orderNumber, proof });
    expect(view).toMatchObject({ ok: true, data: { paymentStatus: "awaiting_payment", testPaymentAvailable: true } });

    // Wrong proof cannot trigger the simulation.
    expect(await simulateTestPaymentAction({ slug: s.slug, orderNumber: placed.data.orderNumber, proof: "x@example.test" })).toMatchObject({ ok: false, code: "not_found" });
    vi.stubEnv("NODE_ENV", "production");
    expect(await simulateTestPaymentAction({ slug: s.slug, orderNumber: placed.data.orderNumber, proof })).toMatchObject({ ok: false, code: "unavailable" });
    vi.unstubAllEnvs();

    const paid = await simulateTestPaymentAction({ slug: s.slug, orderNumber: placed.data.orderNumber, proof });
    expect(paid).toMatchObject({ ok: true, data: { paymentStatus: "paid", testPaymentAvailable: false } });
  });
});

async function orderCount(s: Shop) {
  return (await db.select().from(orders).where(eq(orders.storeId, s.store.id))).length;
}
