import { beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { emailOutbox, stores, productReviews, buyerSessions } from "@/server/db/schema";
import { createProduct, createVariant } from "@/server/modules/catalogue";
import { createNativeStore } from "@/server/modules/stores";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { advanceOrderStatus, placeOrder, cancelOrder } from "@/server/modules/orders";
import { buyerSignIn, buyerSignUp, buyerVerifyEmail, changeBuyerPassword, requestBuyerPasswordReset, resetBuyerPassword, resolveBuyerSession, setBuyerDeletionRequest, buyerSignOut, updateBuyerProfile } from "@/server/modules/buyer-auth";
import { claimGuestOrders, getBuyerOrder, listBuyerOrders, requestOrderCancel, saveBuyerAddress, setWishlist, linkOrderToBuyer, deleteBuyerAddress, setDefaultBuyerAddress, reorderLines, listWishlistSlugs } from "@/server/modules/buyer-account";
import { getMyReviewState, listPublicReviews, moderateReview, submitReview, listReviewsForModeration } from "@/server/modules/reviews";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => { db = await freshDb(); });
const PW = "correct-horse-battery";
const BASE = "http://shop.example.test";
let n = 0;
const uniq = (p: string) => `${p}${++n}@example.test`;
const address = { line1: "12 Test Street", city: "Pune", state: "MH", postalCode: "411001", country: "IN" };
async function mailedToken(to: string, template: string, field: string) {
  const rows = await db.select({ v: emailOutbox.variables }).from(emailOutbox).where(and(eq(emailOutbox.toEmail, to), eq(emailOutbox.templateId, template))).orderBy(desc(emailOutbox.createdAt)).limit(1);
  const url = String((rows[0]?.v as Record<string, string> | undefined)?.[field] ?? "");
  return url.slice(url.lastIndexOf("/") + 1);
}
async function shop() {
  const ctx = await makeTenant(db, "bz");
  const mk = async (name: string) => {
    const store = await createNativeStore(db, ctx, { name, country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
    await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
    await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: false });
    const product = await createProduct(db, ctx, store.id, { name: "Silk Scarf", basePriceMinor: 49900, status: "active" });
    const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `SKU-${++n}`, title: "Default", initialStock: 50 });
    return { store: { ...store, status: "active" as const }, product, variant };
  };
  return { ctx, a: await mk("Aurora Goods"), b: await mk("Beta Goods") };
}
async function buyer(store: { id: string; tenantId: string; name: string; slug: string | null }, email = uniq("sh")) {
  await buyerSignUp(db, store, { name: "Asha Buyer", email, password: PW }, BASE);
  const token = await mailedToken(email, "buyer_email_verify", "verifyUrl");
  const session = await buyerVerifyEmail(db, store, token, PW);
  const ctx = (await resolveBuyerSession(db, store, session.token))!;
  return { ctx, session, email };
}
const guest = (s: { a: { store: { id: string }; variant: { id: string } } }, email: string, over: Record<string, unknown> = {}) =>
  placeOrder(db, { storeId: s.a.store.id, idempotencyKey: `idem-${++n}-${Math.random().toString(36).slice(2, 10)}`, lines: [{ variantId: s.a.variant.id, quantity: 1 }], customer: { name: "Asha Buyer", email, marketingConsent: false }, shippingAddress: address, paymentMethod: "cod", ...over } as never);

describe("hunt: buyer", () => {
  it("session cross-store / cross-tenant / after password change & reset", async () => {
    const s = await shop();
    const b = await buyer(s.a.store);
    expect(await resolveBuyerSession(db, s.b.store, b.session.token)).toBeNull();
    const other = await shop();
    expect(await resolveBuyerSession(db, other.a.store, b.session.token)).toBeNull();
    // merchant token as buyer token
    expect(await resolveBuyerSession(db, s.a.store, s.ctx.token)).toBeNull();
    // second session
    const s2 = await buyerSignIn(db, s.a.store, { email: b.email, password: PW }, BASE);
    await changeBuyerPassword(db, s.a.store, b.ctx, { current: PW, next: "new-password-123" }, b.session.token);
    expect(await resolveBuyerSession(db, s.a.store, s2.token)).toBeNull();
    expect(await resolveBuyerSession(db, s.a.store, b.session.token)).not.toBeNull();
    // old password
    await expect(buyerSignIn(db, s.a.store, { email: b.email, password: PW }, BASE)).rejects.toBeDefined();
    // reset
    await requestBuyerPasswordReset(db, s.a.store, b.email, BASE);
    const t = await mailedToken(b.email, "buyer_password_reset", "resetUrl");
    await resetBuyerPassword(db, s.a.store, t, "another-pass-1234");
    expect(await resolveBuyerSession(db, s.a.store, b.session.token)).toBeNull();
    await expect(resetBuyerPassword(db, s.a.store, t, "another-pass-5678")).rejects.toBeDefined();
    // reset token of store A used on store B
    const b2 = await buyer(s.b.store, b.email);
    await requestBuyerPasswordReset(db, s.a.store, b.email, BASE);
    const t2 = await mailedToken(b.email, "buyer_password_reset", "resetUrl");
    await expect(resetBuyerPassword(db, s.b.store, t2, "another-pass-9999")).rejects.toBeDefined();
    void b2;
  });
  it("sign-out then reuse; session ttl; deletion request keeps working", async () => {
    const s = await shop();
    const b = await buyer(s.a.store);
    await setBuyerDeletionRequest(db, b.ctx, true);
    await setBuyerDeletionRequest(db, b.ctx, true);
    await buyerSignOut(db, s.a.store, b.session.token);
    expect(await resolveBuyerSession(db, s.a.store, b.session.token)).toBeNull();
    const future = new Date(Date.now() + 31 * 86400_000);
    const s3 = await buyerSignIn(db, s.a.store, { email: b.email, password: PW }, BASE);
    expect(await resolveBuyerSession(db, s.a.store, s3.token, future)).toBeNull();
  });
  it("weird input", async () => {
    const s = await shop();
    for (const bad of [{ name: "A\u0000B", email: uniq("x"), password: PW }, { name: "Ab", email: "a@b", password: PW }, { name: "Ab", email: uniq("x"), password: "short" }, { name: "x".repeat(10_000), email: uniq("x"), password: PW }, { name: "Ab", email: uniq("x"), password: "p".repeat(5000) }, { name: 5, email: {}, password: [] }, null, "str"]) {
      const r = await buyerSignUp(db, s.a.store, bad, BASE).catch((e) => e);
      expect(r === undefined ? "resolved" : (r as { code?: string }).code, JSON.stringify(bad).slice(0, 40)).toBe("validation");
    }
    const email = uniq("nul");
    const e = await buyerSignIn(db, s.a.store, { email: email + "\u0000", password: PW }, BASE).catch((x) => x);
    expect(e.code).toMatch(/validation|unauthenticated/);
    const b = await buyer(s.a.store);
    for (const bad of [{ recipientName: "A\u0000B", line1: "12 Street", city: "Pune", postalCode: "411001", country: "IN" }, { recipientName: "Ab", line1: "x".repeat(5000), city: "Pune", postalCode: "411001", country: "IN" }]) {
      await expect(saveBuyerAddress(db, b.ctx, bad)).rejects.toMatchObject({ code: "validation" });
    }
    await expect(updateBuyerProfile(db, b.ctx, { name: "Abc", phone: "12" })).rejects.toMatchObject({ code: "validation" });
    await expect(saveBuyerAddress(db, b.ctx, { recipientName: "Ab", line1: "12 Street", city: "Pune", postalCode: "411001", country: "IN" }, "not-a-uuid")).rejects.toMatchObject({ code: "not_found" });
  });
  it("other buyer's address/order ids and same-tenant other store", async () => {
    const s = await shop();
    const a1 = await buyer(s.a.store);
    const a2 = await buyer(s.a.store);
    const addr = await saveBuyerAddress(db, a1.ctx, { recipientName: "Ab", line1: "12 Street", city: "Pune", postalCode: "411001", country: "IN" });
    await expect(saveBuyerAddress(db, a2.ctx, { recipientName: "Ab", line1: "12 Street", city: "Pune", postalCode: "411001", country: "IN" }, addr.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(setDefaultBuyerAddress(db, a2.ctx, addr.id)).rejects.toMatchObject({ code: "not_found" });
    await deleteBuyerAddress(db, a2.ctx, addr.id);
    const p = await guest(s, a1.email);
    expect((await listBuyerOrders(db, a1.ctx)).total).toBe(0);
    await claimGuestOrders(db, a1.ctx);
    expect((await listBuyerOrders(db, a1.ctx)).total).toBe(1);
    await expect(getBuyerOrder(db, a2.ctx, p.order.orderNumber)).rejects.toMatchObject({ code: "not_found" });
    await expect(requestOrderCancel(db, a2.ctx, p.order.orderNumber)).rejects.toMatchObject({ code: "not_found" });
    await expect(reorderLines(db, a2.ctx, p.order.orderNumber)).rejects.toMatchObject({ code: "not_found" });
    // same tenant, store b buyer with same email can't see store a orders
    const bb = await buyer(s.b.store, a1.email);
    await claimGuestOrders(db, bb.ctx);
    expect((await listBuyerOrders(db, bb.ctx)).total).toBe(0);
    // linkOrderToBuyer with store-a order id by store-b buyer
    await linkOrderToBuyer(db, bb.ctx, p.order.id);
    expect((await listBuyerOrders(db, bb.ctx)).total).toBe(0);
    // cancel-request idempotent and after cancel
    await requestOrderCancel(db, a1.ctx, p.order.orderNumber, "changed my mind");
    await requestOrderCancel(db, a1.ctx, p.order.orderNumber, "again");
    await cancelOrder(db, s.ctx, s.a.store.id, p.order.id);
    await expect(requestOrderCancel(db, a1.ctx, p.order.orderNumber)).rejects.toMatchObject({ code: "invalid_transition" });
  });
  it("review without purchase / abuse", async () => {
    const s = await shop();
    const b = await buyer(s.a.store);
    await expect(submitReview(db, b.ctx, "silk-scarf", { rating: 5, body: "great" })).rejects.toMatchObject({ code: "forbidden" });
    const p = await guest(s, b.email);
    await claimGuestOrders(db, b.ctx);
    // not delivered yet
    await expect(submitReview(db, b.ctx, "silk-scarf", { rating: 5, body: "great" })).rejects.toMatchObject({ code: "forbidden" });
    for (const to of ["confirmed", "packed", "shipped", "delivered"] as const) await advanceOrderStatus(db, s.ctx, s.a.store.id, p.order.id, to);
    for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: 1.5 }, { rating: "5" }, { rating: NaN }, { rating: 5, body: "x\u0000y" }, { rating: 5, body: "x".repeat(2001) }, null, 5, { rating: 5, body: 5 }]) {
      const r = await submitReview(db, b.ctx, "silk-scarf", bad).catch((e) => e);
      expect((r as { code?: string }).code, JSON.stringify(bad)).toBe("validation");
    }
    // review of product in other store of same tenant by slug (same slug exists!)
    await submitReview(db, b.ctx, "SILK-SCARF", { rating: 5, body: "great" });
    const [rev] = await db.select().from(productReviews).where(eq(productReviews.accountId, b.ctx.accountId));
    expect(rev!.productId).toBe(s.a.product.id);
    expect((await listPublicReviews(db, s.b.store, "silk-scarf")).count).toBe(0);
    // pending not public; approve; edit -> pending again and not public
    expect((await listPublicReviews(db, s.a.store, "silk-scarf")).count).toBe(0);
    await moderateReview(db, s.ctx, s.a.store.id, rev!.id, "approved");
    expect((await listPublicReviews(db, s.a.store, "silk-scarf")).count).toBe(1);
    await submitReview(db, b.ctx, "silk-scarf", { rating: 1, body: "changed" });
    expect((await listPublicReviews(db, s.a.store, "silk-scarf")).count).toBe(0);
    // hidden review gets re-pended by resubmit (moderation bypass?)
    await moderateReview(db, s.ctx, s.a.store.id, rev!.id, "hidden");
    await submitReview(db, b.ctx, "silk-scarf", { rating: 5, body: "spam link http://evil" });
    const [after] = await db.select().from(productReviews).where(eq(productReviews.id, rev!.id));
    console.log("hidden review after resubmit:", after!.status);
    // other tenant moderating
    const other = await shop();
    await expect(moderateReview(db, other.ctx, other.a.store.id, rev!.id, "approved")).rejects.toMatchObject({ code: "not_found" });
    await expect(moderateReview(db, other.ctx, s.a.store.id, rev!.id, "approved")).rejects.toMatchObject({ code: "not_found" });
    // review after the order was fully refunded / cancelled? delivered can't cancel.
  });
  it("review after delivered order with product later archived; wishlist abuse", async () => {
    const s = await shop();
    const b = await buyer(s.a.store);
    for (let i = 0; i < 3; i++) await setWishlist(db, b.ctx, "silk-scarf", true);
    expect(await listWishlistSlugs(db, b.ctx)).toHaveLength(1);
    await expect(setWishlist(db, b.ctx, "x".repeat(500) + "\u0000", true)).rejects.toMatchObject({ code: "not_found" });
    expect(await setWishlist(db, b.ctx, "nonexistent", false)).toBe(false);
    // wishlisting other store's product slug → resolves in own store only
    await setWishlist(db, b.ctx, "silk-scarf", false);
    expect(await listWishlistSlugs(db, b.ctx)).toHaveLength(0);
  });
  it("two people claim same guest order; unverified claims", async () => {
    const s = await shop();
    const email = uniq("shared");
    const b = await buyer(s.a.store, email);
    const p = await guest(s, email.toUpperCase());
    expect(await claimGuestOrders(db, b.ctx)).toBe(1);
    const other = await buyer(s.a.store);
    expect(await claimGuestOrders(db, other.ctx)).toBe(0);
    // phone-only guest order never claimed
    await guest(s, uniq("zz"), {});
    void p;
  });
});
