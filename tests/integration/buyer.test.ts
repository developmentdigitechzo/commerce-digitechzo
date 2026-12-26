import { beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import {
  buyerAccounts,
  buyerAddresses,
  buyerCancelRequests,
  buyerOrderLinks,
  buyerSessions,
  buyerTokens,
  consentRecords,
  emailOutbox,
  orders,
  productReviews,
  storeCustomers,
  stores,
  wishlistItems,
  type Role,
  type Store,
} from "@/server/db/schema";
import { resolveSession } from "@/server/modules/accounts";
import { createCategory, createProduct, createVariant, updateProduct } from "@/server/modules/catalogue";
import { createNativeStore } from "@/server/modules/stores";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { advanceOrderStatus, placeOrder } from "@/server/modules/orders";
import { listPublicProducts } from "@/server/modules/storefront";
import {
  BUYER_RESET_MAX_PER_HOUR,
  BUYER_RESET_TTL_MS,
  BUYER_SESSION_TTL_MS,
  BUYER_VERIFY_TTL_MS,
  INVALID_BUYER_LOGIN,
  buyerSignIn,
  buyerSignOut,
  buyerSignUp,
  buyerTokenUsable,
  buyerVerifyEmail,
  changeBuyerPassword,
  getBuyerMarketingConsent,
  requestBuyerPasswordReset,
  resetBuyerPassword,
  resolveBuyerSession,
  setBuyerDeletionRequest,
  setBuyerMarketingConsent,
  updateBuyerProfile,
  type BuyerContext,
} from "@/server/modules/buyer-auth";
import {
  MAX_ADDRESSES,
  claimGuestOrders,
  deleteBuyerAddress,
  getBuyerOrder,
  getCancelRequestForOrder,
  linkOrderToBuyer,
  listBuyerAddresses,
  listBuyerOrders,
  listWishlistCards,
  listWishlistSlugs,
  reorderLines,
  requestOrderCancel,
  saveBuyerAddress,
  setDefaultBuyerAddress,
  setWishlist,
} from "@/server/modules/buyer-account";
import { getMyReviewState, listPublicReviews, listReviewsForModeration, moderateReview, reviewDisplayName, submitReview } from "@/server/modules/reviews";
import { getCustomerDetail, listCustomers } from "@/server/modules/customers";
import { currentConsent } from "@/server/modules/automation-consent";
import { buyerLimiters } from "@/server/security/buyer-limiters";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const PW = "correct-horse-battery";
const BASE = "http://shop.example.test";
const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
let n = 0;
const uniq = (p: string) => `${p}${++n}@example.test`;
const address = { line1: "12 Test Street", city: "Pune", state: "MH", postalCode: "411001", country: "IN" };

type Ctx = Awaited<ReturnType<typeof makeTenant>>;
async function openStore(ctx: Ctx, name = "Aurora Goods"): Promise<Store> {
  const store = await createNativeStore(db, ctx, { ...profile, name });
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: false });
  return { ...store, status: "active" };
}
async function addProduct(ctx: Ctx, store: Store, name: string, price: number, over: Record<string, unknown> = {}) {
  const product = await createProduct(db, ctx, store.id, { name, basePriceMinor: price, status: "active", ...over });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `SKU-${++n}`, title: "Default", initialStock: 50 });
  return { product, variant };
}
async function shop(label = "buy") {
  const ctx = await makeTenant(db, label);
  const store = await openStore(ctx);
  const { product, variant } = await addProduct(ctx, store, "Silk Scarf", 49900);
  return { ctx, store, product, variant };
}
type Shop = Awaited<ReturnType<typeof shop>>;

/** Newest queued link token of a template for an address (variables are kept while the mail is queued). */
async function mailedToken(to: string, template: string, field: string): Promise<string> {
  const rows = await db.select({ v: emailOutbox.variables }).from(emailOutbox).where(and(eq(emailOutbox.toEmail, to), eq(emailOutbox.templateId, template))).orderBy(desc(emailOutbox.createdAt)).limit(1);
  const url = String((rows[0]?.v as Record<string, string> | undefined)?.[field] ?? "");
  return url.slice(url.lastIndexOf("/") + 1);
}
const mailCount = async (to: string, template?: string) =>
  (await db.select({ id: emailOutbox.id }).from(emailOutbox).where(and(eq(emailOutbox.toEmail, to), template ? eq(emailOutbox.templateId, template) : undefined))).length;

/** Signs up and confirms a buyer at a store; returns the context and session token. */
async function verifiedBuyer(store: Store, email = uniq("shopper"), name = "Asha Buyer") {
  await buyerSignUp(db, store, { name, email, password: PW }, BASE);
  const token = await mailedToken(email, "buyer_email_verify", "verifyUrl");
  const session = await buyerVerifyEmail(db, store, token, PW);
  const ctx = (await resolveBuyerSession(db, store, session.token))!;
  return { ctx, session, email };
}
const guestOrder = (s: Shop, email: string, over: Record<string, unknown> = {}) =>
  placeOrder(db, {
    storeId: s.store.id,
    idempotencyKey: `idem-${++n}-${Math.random().toString(36).slice(2, 10)}`,
    lines: [{ variantId: s.variant.id, quantity: 1 }],
    customer: { name: "Asha Buyer", email, marketingConsent: false },
    shippingAddress: address,
    paymentMethod: "cod",
    ...over,
  });
async function deliver(s: Shop, orderId: string) {
  for (const to of ["confirmed", "packed", "shipped", "delivered"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, orderId, to);
}

describe("buyer sign-up, confirmation and sign-in", () => {
  it("answers the same way for new, unconfirmed and confirmed addresses, and never signs anyone in", async () => {
    const s = await shop();
    const email = uniq("enum");
    await expect(buyerSignUp(db, s.store, { name: "Asha Buyer", email, password: PW }, BASE)).resolves.toBeUndefined();
    await expect(buyerSignUp(db, s.store, { name: "Asha Again", email, password: PW }, BASE)).resolves.toBeUndefined();
    expect(await db.select().from(buyerSessions).where(eq(buyerSessions.storeId, s.store.id))).toHaveLength(0);
    const token = await mailedToken(email, "buyer_email_verify", "verifyUrl");
    await buyerVerifyEmail(db, s.store, token, PW);
    // A third party "signing up" with a confirmed address changes nothing and only notifies the owner.
    await expect(buyerSignUp(db, s.store, { name: "Mallory", email, password: "another-long-password" }, BASE)).resolves.toBeUndefined();
    expect(await mailCount(email, "buyer_account_exists")).toBe(1);
    await expect(buyerSignIn(db, s.store, { email, password: "another-long-password" }, BASE)).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(buyerSignIn(db, s.store, { email, password: PW }, BASE)).resolves.toMatchObject({ token: expect.any(String) });
    const [a] = await db.select().from(buyerAccounts).where(and(eq(buyerAccounts.storeId, s.store.id), eq(buyerAccounts.email, email)));
    expect(a!.name).toBe("Asha Again");
    expect(a!.passwordHash).not.toContain(PW);
  });

  it("gives one generic sign-in error for unknown email, wrong password and unconfirmed email", async () => {
    const s = await shop();
    const email = uniq("generic");
    await buyerSignUp(db, s.store, { name: "Asha Buyer", email, password: PW }, BASE);
    const errors = await Promise.all([
      buyerSignIn(db, s.store, { email: uniq("nobody"), password: PW }, BASE).catch((e) => e),
      buyerSignIn(db, s.store, { email, password: "wrong-password-here" }, BASE).catch((e) => e),
      buyerSignIn(db, s.store, { email, password: PW }, BASE).catch((e) => e),
    ]);
    for (const e of errors) expect(e).toMatchObject({ code: "unauthenticated", message: INVALID_BUYER_LOGIN });
    expect(await db.select().from(buyerSessions).where(eq(buyerSessions.storeId, s.store.id))).toHaveLength(0);
  });

  it("confirmation needs the link and the password, is single-use and expires", async () => {
    const s = await shop();
    const email = uniq("verify");
    await buyerSignUp(db, s.store, { name: "Asha Buyer", email, password: PW }, BASE);
    const token = await mailedToken(email, "buyer_email_verify", "verifyUrl");
    expect(token.length).toBeGreaterThan(20);
    // Only the hash is stored.
    const stored = await db.select().from(buyerTokens).where(eq(buyerTokens.storeId, s.store.id));
    expect(stored.some((t) => t.tokenHash === token)).toBe(false);
    // The link alone (e.g. an attacker who pre-registered someone's address) is not enough, and does not burn the link.
    await expect(buyerVerifyEmail(db, s.store, token, "not-the-password")).rejects.toMatchObject({ code: "validation" });
    expect(await buyerTokenUsable(db, s.store, "email_verify", token)).toBe(true);
    // Expired.
    await expect(buyerVerifyEmail(db, s.store, token, PW, new Date(Date.now() + BUYER_VERIFY_TTL_MS + 1000))).rejects.toMatchObject({ code: "validation" });
    const session = await buyerVerifyEmail(db, s.store, token, PW);
    expect(await resolveBuyerSession(db, s.store, session.token)).toMatchObject({ email });
    // Single use.
    await expect(buyerVerifyEmail(db, s.store, token, PW)).rejects.toMatchObject({ code: "validation" });
    expect(await buyerTokenUsable(db, s.store, "email_verify", token)).toBe(false);
    await expect(buyerVerifyEmail(db, s.store, "short", PW)).rejects.toMatchObject({ code: "validation" });
  });

  it("signing in before confirming keeps the first link alive; confirming ends every link", async () => {
    const s = await shop();
    const email = uniq("early");
    await buyerSignUp(db, s.store, { name: "Asha Buyer", email, password: PW }, BASE);
    const first = await mailedToken(email, "buyer_email_verify", "verifyUrl");
    await expect(buyerSignIn(db, s.store, { email, password: PW }, BASE)).rejects.toMatchObject({ code: "unauthenticated" });
    expect(await mailCount(email, "buyer_email_verify")).toBe(2);
    expect(await buyerTokenUsable(db, s.store, "email_verify", first)).toBe(true);
    await buyerVerifyEmail(db, s.store, first, PW);
    const rows = await db.select().from(buyerTokens).where(and(eq(buyerTokens.storeId, s.store.id), eq(buyerTokens.purpose, "email_verify")));
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.usedAt !== null)).toBe(true);
  });

  it("validates sign-up input", async () => {
    const s = await shop();
    await expect(buyerSignUp(db, s.store, { name: "A", email: "nope", password: "short" }, BASE)).rejects.toMatchObject({ code: "validation", fieldErrors: expect.objectContaining({ email: expect.any(String), password: expect.any(String) }) });
    await expect(buyerSignUp(db, s.store, { name: "Asha Buyer", email: uniq("ph"), password: PW, phone: "abc" }, BASE)).rejects.toMatchObject({ code: "validation" });
  });

  it("sessions: hash only, expire, sign out, and are bound to one store", async () => {
    const s = await shop();
    const other = await openStore(s.ctx, "Second Shop"); // same merchant, another store
    const b = await verifiedBuyer(s.store);
    const rows = await db.select().from(buyerSessions).where(eq(buyerSessions.accountId, b.ctx.accountId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toBe(b.session.token);
    expect(await resolveBuyerSession(db, other, b.session.token)).toBeNull();
    expect(await resolveBuyerSession(db, s.store, b.session.token, new Date(Date.now() + BUYER_SESSION_TTL_MS + 1000))).toBeNull();
    expect(await resolveBuyerSession(db, s.store, "x".repeat(300))).toBeNull();
    await buyerSignOut(db, other, b.session.token); // another store cannot end it
    expect(await resolveBuyerSession(db, s.store, b.session.token)).not.toBeNull();
    await buyerSignOut(db, s.store, b.session.token);
    expect(await resolveBuyerSession(db, s.store, b.session.token)).toBeNull();
  });

  it("buyer and merchant sessions never work in each other's place", async () => {
    const s = await shop();
    const b = await verifiedBuyer(s.store);
    expect(await resolveSession(db, b.session.token)).toBeNull();
    expect(await resolveBuyerSession(db, s.store, s.ctx.token)).toBeNull();
  });

  it("the same email at two stores is two unrelated accounts", async () => {
    const a = await shop();
    const second = await openStore(a.ctx, "Second Shop");
    const email = uniq("twice");
    const one = await verifiedBuyer(a.store, email);
    await expect(buyerSignIn(db, second, { email, password: PW }, BASE)).rejects.toMatchObject({ code: "unauthenticated" });
    const two = await verifiedBuyer(second, email);
    expect(two.ctx.accountId).not.toBe(one.ctx.accountId);
    expect(two.ctx.customerId).not.toBe(one.ctx.customerId);
    // A confirmation link of store A cannot be used at store B.
    const e2 = uniq("xstore");
    await buyerSignUp(db, a.store, { name: "Asha Buyer", email: e2, password: PW }, BASE);
    const t = await mailedToken(e2, "buyer_email_verify", "verifyUrl");
    await expect(buyerVerifyEmail(db, second, t, PW)).rejects.toMatchObject({ code: "validation" });
  });
});

describe("buyer password reset and change", () => {
  it("same outcome for known and unknown addresses; the link is single-use, expires and ends every session", async () => {
    const s = await shop();
    const b = await verifiedBuyer(s.store);
    const unknown = uniq("ghost");
    await expect(requestBuyerPasswordReset(db, s.store, unknown, BASE)).resolves.toBeUndefined();
    await expect(requestBuyerPasswordReset(db, s.store, b.email, BASE)).resolves.toBeUndefined();
    expect(await mailCount(unknown)).toBe(0);
    await expect(requestBuyerPasswordReset(db, s.store, "not an email", BASE)).rejects.toMatchObject({ code: "validation" });
    const token = await mailedToken(b.email, "buyer_password_reset", "resetUrl");
    await expect(resetBuyerPassword(db, s.store, token, "short")).rejects.toMatchObject({ code: "validation" });
    await expect(resetBuyerPassword(db, s.store, token, "a-brand-new-password", new Date(Date.now() + BUYER_RESET_TTL_MS + 1000))).rejects.toMatchObject({ code: "validation" });
    await resetBuyerPassword(db, s.store, token, "a-brand-new-password");
    await expect(resetBuyerPassword(db, s.store, token, "yet-another-password")).rejects.toMatchObject({ code: "validation" });
    expect(await resolveBuyerSession(db, s.store, b.session.token)).toBeNull();
    await expect(buyerSignIn(db, s.store, { email: b.email, password: PW }, BASE)).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(buyerSignIn(db, s.store, { email: b.email, password: "a-brand-new-password" }, BASE)).resolves.toBeTruthy();
    expect(await mailCount(b.email, "buyer_password_changed")).toBe(1);
  });

  it("bounds reset emails per hour and retires older links", async () => {
    const s = await shop();
    const b = await verifiedBuyer(s.store);
    await requestBuyerPasswordReset(db, s.store, b.email, BASE);
    const first = await mailedToken(b.email, "buyer_password_reset", "resetUrl");
    for (let i = 0; i < BUYER_RESET_MAX_PER_HOUR + 3; i += 1) await requestBuyerPasswordReset(db, s.store, b.email, BASE);
    expect(await mailCount(b.email, "buyer_password_reset")).toBe(BUYER_RESET_MAX_PER_HOUR);
    await expect(resetBuyerPassword(db, s.store, first, "a-brand-new-password")).rejects.toMatchObject({ code: "validation" });
  });

  it("a reset link of one store does not work at another", async () => {
    const s = await shop();
    const second = await openStore(s.ctx, "Second Shop");
    const b = await verifiedBuyer(s.store);
    await requestBuyerPasswordReset(db, s.store, b.email, BASE);
    const token = await mailedToken(b.email, "buyer_password_reset", "resetUrl");
    await expect(resetBuyerPassword(db, second, token, "a-brand-new-password")).rejects.toMatchObject({ code: "validation" });
    expect(await buyerTokenUsable(db, s.store, "password_reset", token)).toBe(true);
  });

  it("changing the password needs the current one and ends the other sessions only", async () => {
    const s = await shop();
    const b = await verifiedBuyer(s.store);
    const second = await buyerSignIn(db, s.store, { email: b.email, password: PW }, BASE);
    await expect(changeBuyerPassword(db, s.store, b.ctx, { current: "wrong-current-pw", next: "a-brand-new-password" }, b.session.token)).rejects.toMatchObject({ code: "validation", fieldErrors: { current: expect.any(String) } });
    await changeBuyerPassword(db, s.store, b.ctx, { current: PW, next: "a-brand-new-password" }, b.session.token);
    expect(await resolveBuyerSession(db, s.store, b.session.token)).not.toBeNull();
    expect(await resolveBuyerSession(db, s.store, second.token)).toBeNull();
  });

  it("profile updates are validated and only touch the own account", async () => {
    const s = await shop();
    const a = await verifiedBuyer(s.store);
    const b = await verifiedBuyer(s.store);
    await updateBuyerProfile(db, a.ctx, { name: "New Name", phone: "+91 98765 43210" });
    await expect(updateBuyerProfile(db, a.ctx, { name: "", phone: "" })).rejects.toMatchObject({ code: "validation" });
    expect(await resolveBuyerSession(db, s.store, a.session.token)).toMatchObject({ name: "New Name", phone: "+919876543210" });
    expect(await resolveBuyerSession(db, s.store, b.session.token)).toMatchObject({ name: "Asha Buyer", phone: null });
  });
});

describe("buyer rate limits", () => {
  it("each limiter refuses after its burst and keys are independent", () => {
    for (const [name, limiter] of Object.entries(buyerLimiters)) {
      const key = `test-${name}-${Math.random()}`;
      let allowed = 0;
      for (let i = 0; i < 500; i += 1) if (limiter.take(key, 1_000_000)) allowed += 1;
      expect(allowed, name).toBeGreaterThan(0);
      expect(allowed, name).toBeLessThan(500);
      expect(limiter.take(`${key}-other`, 1_000_000), name).toBe(true);
    }
    const k = `login-${Math.random()}`;
    const results = Array.from({ length: 7 }, () => buyerLimiters.loginPerEmail.take(k, 2_000_000));
    expect(results).toEqual([true, true, true, true, true, false, false]);
  });
});

describe("orders in the account", () => {
  it("guest orders are attached only after the email is confirmed, and only at that store", async () => {
    const s = await shop();
    const other = await shop("buy2");
    const email = uniq("guest");
    const g1 = await guestOrder(s, email);
    await guestOrder(other, email); // same email at an unrelated store
    await guestOrder(s, uniq("someone-else"));
    await buyerSignUp(db, s.store, { name: "Asha Buyer", email, password: PW }, BASE);
    // Unconfirmed: there is no session and no link.
    expect(await db.select().from(buyerOrderLinks).where(eq(buyerOrderLinks.storeId, s.store.id))).toHaveLength(0);
    const token = await mailedToken(email, "buyer_email_verify", "verifyUrl");
    const session = await buyerVerifyEmail(db, s.store, token, PW);
    const ctx = (await resolveBuyerSession(db, s.store, session.token))!;
    expect((await listBuyerOrders(db, ctx)).total).toBe(0);
    expect(await claimGuestOrders(db, ctx)).toBe(1);
    expect(await claimGuestOrders(db, ctx)).toBe(0); // idempotent
    const list = await listBuyerOrders(db, ctx);
    expect(list.rows.map((r) => r.orderNumber)).toEqual([g1.order.orderNumber]);
    const links = await db.select().from(buyerOrderLinks).where(eq(buyerOrderLinks.accountId, ctx.accountId));
    expect(links).toMatchObject([{ orderId: g1.order.id, source: "verified_email" }]);
    expect(await db.select().from(buyerOrderLinks).where(eq(buyerOrderLinks.storeId, other.store.id))).toHaveLength(0);
  });

  it("an order placed while signed in is attached; nobody else can read it", async () => {
    const s = await shop();
    const a = await verifiedBuyer(s.store);
    const b = await verifiedBuyer(s.store);
    const placed = await guestOrder(s, uniq("different-contact"));
    await linkOrderToBuyer(db, a.ctx, placed.order.id);
    await linkOrderToBuyer(db, b.ctx, placed.order.id); // already attached: stays with A
    await linkOrderToBuyer(db, a.ctx, "not-a-uuid");
    const detail = await getBuyerOrder(db, a.ctx, placed.order.orderNumber);
    expect(detail.view.orderNumber).toBe(placed.order.orderNumber);
    expect(detail.view.totalMinor).toBe(49900);
    expect(detail.canRequestCancel).toBe(true);
    await expect(getBuyerOrder(db, b.ctx, placed.order.orderNumber)).rejects.toMatchObject({ code: "not_found" });
    await expect(getBuyerOrder(db, a.ctx, "abc")).rejects.toMatchObject({ code: "not_found" });
    expect((await listBuyerOrders(db, b.ctx)).rows).toHaveLength(0);
    // A buyer of another store (same order number sequence) cannot link or read it either.
    const other = await shop("buy3");
    const c = await verifiedBuyer(other.store);
    await linkOrderToBuyer(db, c.ctx, placed.order.id);
    await expect(getBuyerOrder(db, c.ctx, placed.order.orderNumber)).rejects.toMatchObject({ code: "not_found" });
  });

  it("order history is paginated and bounded", async () => {
    const s = await shop();
    const b = await verifiedBuyer(s.store);
    for (let i = 0; i < 12; i += 1) await linkOrderToBuyer(db, b.ctx, (await guestOrder(s, uniq("pg"))).order.id);
    const p1 = await listBuyerOrders(db, b.ctx, 1);
    const p2 = await listBuyerOrders(db, b.ctx, 2);
    const far = await listBuyerOrders(db, b.ctx, 999);
    expect([p1.total, p1.totalPages, p1.rows.length, p2.rows.length, far.page]).toEqual([12, 2, 10, 2, 2]);
    expect(p1.rows[0]!.orderNumber).toBeGreaterThan(p1.rows[9]!.orderNumber);
  });

  it("a cancel request is recorded once, cancels nothing, and is refused after shipping", async () => {
    const s = await shop();
    const a = await verifiedBuyer(s.store);
    const b = await verifiedBuyer(s.store);
    const o = await guestOrder(s, a.email);
    await claimGuestOrders(db, a.ctx);
    await expect(requestOrderCancel(db, b.ctx, o.order.orderNumber)).rejects.toMatchObject({ code: "not_found" });
    await requestOrderCancel(db, a.ctx, o.order.orderNumber, "Ordered by mistake");
    await requestOrderCancel(db, a.ctx, o.order.orderNumber, "again");
    expect(await db.select().from(buyerCancelRequests).where(eq(buyerCancelRequests.orderId, o.order.id))).toHaveLength(1);
    const [row] = await db.select().from(orders).where(eq(orders.id, o.order.id));
    expect(row!.status).toBe("placed");
    expect(await getCancelRequestForOrder(db, { tenantId: s.ctx.tenantId, storeId: s.store.id, orderId: o.order.id })).toMatchObject({ reason: "Ordered by mistake" });
    expect(await getCancelRequestForOrder(db, { tenantId: s.ctx.tenantId, storeId: crypto.randomUUID(), orderId: o.order.id })).toBeNull();
    const d = await getBuyerOrder(db, a.ctx, o.order.orderNumber);
    expect(d.cancelRequestedAt).toBeInstanceOf(Date);
    const shipped = await guestOrder(s, a.email);
    await claimGuestOrders(db, a.ctx);
    for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, shipped.order.id, to);
    await expect(requestOrderCancel(db, a.ctx, shipped.order.orderNumber)).rejects.toMatchObject({ code: "invalid_transition" });
    expect((await getBuyerOrder(db, a.ctx, shipped.order.orderNumber)).canRequestCancel).toBe(false);
  });

  it("buy again returns only cart lines of the buyer's own order (no prices)", async () => {
    const s = await shop();
    const a = await verifiedBuyer(s.store);
    const b = await verifiedBuyer(s.store);
    const o = await guestOrder(s, a.email, { lines: [{ variantId: s.variant.id, quantity: 3 }] });
    await claimGuestOrders(db, a.ctx);
    expect(await reorderLines(db, a.ctx, o.order.orderNumber)).toEqual([{ variantId: s.variant.id, quantity: 3 }]);
    await expect(reorderLines(db, b.ctx, o.order.orderNumber)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("saved addresses", () => {
  const addr = (over: Record<string, unknown> = {}) => ({ recipientName: "Asha Buyer", line1: "12 Test Street", city: "Pune", state: "MH", postalCode: "411001", country: "in", ...over });

  it("creates, edits, keeps exactly one default, deletes, and validates", async () => {
    const s = await shop();
    const a = await verifiedBuyer(s.store);
    const first = await saveBuyerAddress(db, a.ctx, addr());
    expect(first).toMatchObject({ isDefault: true, country: "IN" }); // the first address becomes the default
    const second = await saveBuyerAddress(db, a.ctx, addr({ line1: "99 Other Road", isDefault: true }));
    let list = await listBuyerAddresses(db, a.ctx);
    expect(list.filter((x) => x.isDefault).map((x) => x.id)).toEqual([second.id]);
    await setDefaultBuyerAddress(db, a.ctx, first.id);
    list = await listBuyerAddresses(db, a.ctx);
    expect(list[0]).toMatchObject({ id: first.id, isDefault: true });
    expect(list.filter((x) => x.isDefault)).toHaveLength(1);
    const edited = await saveBuyerAddress(db, a.ctx, addr({ city: "Mumbai" }), second.id);
    expect(edited).toMatchObject({ id: second.id, city: "Mumbai" });
    await deleteBuyerAddress(db, a.ctx, first.id);
    list = await listBuyerAddresses(db, a.ctx);
    expect(list).toHaveLength(1);
    expect(list[0]!.isDefault).toBe(true); // a default always remains while an address exists
    await expect(saveBuyerAddress(db, a.ctx, addr({ postalCode: "!", country: "India" }))).rejects.toMatchObject({ code: "validation", fieldErrors: expect.objectContaining({ postalCode: expect.any(String), country: expect.any(String) }) });
    await expect(saveBuyerAddress(db, a.ctx, addr({ line1: "" }))).rejects.toMatchObject({ code: "validation" });
  });

  it("is bounded per account", async () => {
    const s = await shop();
    const a = await verifiedBuyer(s.store);
    for (let i = 0; i < MAX_ADDRESSES; i += 1) await saveBuyerAddress(db, a.ctx, addr({ line1: `${i + 1} Test Street` }));
    await expect(saveBuyerAddress(db, a.ctx, addr())).rejects.toMatchObject({ code: "limit_reached" });
    expect(await listBuyerAddresses(db, a.ctx)).toHaveLength(MAX_ADDRESSES);
  });

  it("another buyer (same store, other store, other tenant) cannot read, edit, default or delete it", async () => {
    const s = await shop();
    const a = await verifiedBuyer(s.store);
    const mine = await saveBuyerAddress(db, a.ctx, addr());
    const sameStore = await verifiedBuyer(s.store);
    const sameTenant = await verifiedBuyer(await openStore(s.ctx, "Second Shop"));
    const otherTenant = await verifiedBuyer((await shop("buy4")).store);
    for (const x of [sameStore, sameTenant, otherTenant]) {
      expect(await listBuyerAddresses(db, x.ctx)).toHaveLength(0);
      await expect(saveBuyerAddress(db, x.ctx, addr({ city: "Hacked" }), mine.id)).rejects.toMatchObject({ code: "not_found" });
      await expect(setDefaultBuyerAddress(db, x.ctx, mine.id)).rejects.toMatchObject({ code: "not_found" });
      await deleteBuyerAddress(db, x.ctx, mine.id); // deleting is idempotent: someone else's id simply matches nothing
      expect(await db.select().from(buyerAddresses).where(eq(buyerAddresses.id, mine.id))).toHaveLength(1);
    }
    // A forged context (right account id, wrong store) reaches nothing.
    const forged: BuyerContext = { ...a.ctx, storeId: sameTenant.ctx.storeId };
    expect(await listBuyerAddresses(db, forged)).toHaveLength(0);
    expect((await db.select().from(buyerAddresses).where(eq(buyerAddresses.id, mine.id)))[0]!.city).toBe("Pune");
  });
});

describe("wishlist", () => {
  it("adds and removes idempotently, shows current prices, and drops products no longer on sale", async () => {
    const s = await shop();
    const a = await verifiedBuyer(s.store);
    const extra = await addProduct(s.ctx, s.store, "Wool Shawl", 150000);
    expect(await setWishlist(db, a.ctx, s.product.slug, true)).toBe(true);
    expect(await setWishlist(db, a.ctx, s.product.slug, true)).toBe(true);
    await setWishlist(db, a.ctx, extra.product.slug, true);
    expect(await db.select().from(wishlistItems).where(eq(wishlistItems.accountId, a.ctx.accountId))).toHaveLength(2);
    expect((await listWishlistSlugs(db, a.ctx)).sort()).toEqual([s.product.slug, extra.product.slug].sort());
    const cards = await listWishlistCards(db, a.ctx);
    expect(cards.find((c) => c.slug === extra.product.slug)!.priceMinor).toBe(150000);
    await updateProduct(db, s.ctx, s.store.id, extra.product.id, { status: "draft" });
    expect(await listWishlistSlugs(db, a.ctx)).toEqual([s.product.slug]);
    expect(await setWishlist(db, a.ctx, s.product.slug, false)).toBe(false);
    expect(await setWishlist(db, a.ctx, s.product.slug, false)).toBe(false);
    expect(await listWishlistCards(db, a.ctx)).toEqual([]);
    await expect(setWishlist(db, a.ctx, "no-such-product", true)).rejects.toMatchObject({ code: "not_found" });
  });

  it("is private per account and cannot hold another store's product", async () => {
    const s = await shop();
    const a = await verifiedBuyer(s.store);
    const b = await verifiedBuyer(s.store);
    const second = await openStore(s.ctx, "Second Shop");
    const foreign = await addProduct(s.ctx, second, "Foreign Hat", 1000);
    const c = await verifiedBuyer(second);
    await setWishlist(db, a.ctx, s.product.slug, true);
    expect(await listWishlistSlugs(db, b.ctx)).toEqual([]);
    expect(await listWishlistSlugs(db, c.ctx)).toEqual([]);
    await expect(setWishlist(db, a.ctx, foreign.product.slug, true)).rejects.toMatchObject({ code: "not_found" });
    await expect(setWishlist(db, c.ctx, s.product.slug, true)).rejects.toMatchObject({ code: "not_found" });
    expect(await setWishlist(db, b.ctx, s.product.slug, false)).toBe(false);
    expect(await listWishlistSlugs(db, a.ctx)).toEqual([s.product.slug]);
  });
});

describe("product search", () => {
  it("filters by text, category and price range, sorts and paginates, inside one store only", async () => {
    const s = await shop("srch");
    const cat = await createCategory(db, s.ctx, s.store.id, { name: "Winter" });
    await addProduct(s.ctx, s.store, "Wool Shawl", 150000, { categoryId: cat.id });
    await addProduct(s.ctx, s.store, "Cotton Scarf", 20000, { categoryId: cat.id });
    await addProduct(s.ctx, s.store, "100% Linen Wrap", 80000);
    await addProduct(s.ctx, s.store, "Under_score Belt", 5000);
    const other = await shop("srch2");
    await addProduct(other.ctx, other.store, "Wool Shawl Elsewhere", 100);
    const names = async (o: Parameters<typeof listPublicProducts>[2]) => (await listPublicProducts(db, s.store, o)).items.map((i) => i.name);

    expect(await names({ q: "scarf", sort: "name" })).toEqual(["Cotton Scarf", "Silk Scarf"]);
    expect(await names({ q: "SHAWL" })).toEqual(["Wool Shawl"]);
    expect(await names({ category: cat.slug, sort: "price_asc" })).toEqual(["Cotton Scarf", "Wool Shawl"]);
    expect(await names({ minPriceMinor: 40000, maxPriceMinor: 90000, sort: "price_asc" })).toEqual(["Silk Scarf", "100% Linen Wrap"]);
    expect(await names({ maxPriceMinor: 5000 })).toEqual(["Under_score Belt"]);
    expect(await names({ minPriceMinor: 150001 })).toEqual([]);
    expect(await names({ sort: "price_desc" })).toEqual(["Wool Shawl", "100% Linen Wrap", "Silk Scarf", "Cotton Scarf", "Under_score Belt"]);
    expect((await names({ sort: "newest" }))[0]).toBe("Under_score Belt");
    // Nonsense price bounds are ignored, never an error.
    expect((await names({ minPriceMinor: -5, maxPriceMinor: Number.NaN })).length).toBe(5);

    const p1 = await listPublicProducts(db, s.store, { sort: "name", page: 1, pageSize: 2 });
    const p3 = await listPublicProducts(db, s.store, { sort: "name", page: 3, pageSize: 2 });
    expect([p1.total, p1.totalPages, p1.items.length, p3.items.length]).toEqual([5, 3, 2, 1]);
    expect((await listPublicProducts(db, s.store, { pageSize: 100000 })).pageSize).toBeLessThanOrEqual(48);
  });

  it("treats %, _ and quotes in the query as plain text (no wildcard or SQL injection)", async () => {
    const s = await shop("inj");
    await addProduct(s.ctx, s.store, "100% Linen Wrap", 80000);
    await addProduct(s.ctx, s.store, "Under_score Belt", 5000);
    const names = async (q: string) => (await listPublicProducts(db, s.store, { q, sort: "name" })).items.map((i) => i.name);
    expect(await names("%")).toEqual(["100% Linen Wrap"]);
    expect(await names("_")).toEqual(["Under_score Belt"]);
    expect(await names("%%%")).toEqual([]);
    expect(await names("' OR 1=1 --")).toEqual([]);
    expect(await names("'; drop table products; --")).toEqual([]);
    expect(await names("\\")).toEqual([]);
    expect((await names("")).length).toBe(3);
    expect(await names("x".repeat(5000))).toEqual([]);
    // "recently viewed" lookups by slug are bounded and store-scoped
    const other = await shop("inj2");
    const bySlug = await listPublicProducts(db, s.store, { slugs: [s.product.slug, other.product.slug + "-x", "' or 1=1"], pageSize: 48 });
    expect(bySlug.items.map((i) => i.slug)).toEqual([s.product.slug]);
    expect((await listPublicProducts(db, s.store, { slugs: [] })).items).toEqual([]);
  });
});

describe("reviews", () => {
  it("only a buyer with a delivered order of the product can review; edits go back to pending", async () => {
    const s = await shop("rev");
    const a = await verifiedBuyer(s.store, undefined, "Asha Buyer");
    const stranger = await verifiedBuyer(s.store);
    const o = await guestOrder(s, a.email);
    await claimGuestOrders(db, a.ctx);
    expect(await getMyReviewState(db, a.ctx, s.product.slug)).toEqual({ eligible: false, review: null });
    await expect(submitReview(db, a.ctx, s.product.slug, { rating: 5, body: "Lovely" })).rejects.toMatchObject({ code: "forbidden" });
    await deliver(s, o.order.id);
    await expect(submitReview(db, stranger.ctx, s.product.slug, { rating: 1, body: "Never bought it" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(submitReview(db, a.ctx, s.product.slug, { rating: 6, body: "x" })).rejects.toMatchObject({ code: "validation" });
    await expect(submitReview(db, a.ctx, s.product.slug, { rating: 0 })).rejects.toMatchObject({ code: "validation" });
    await expect(submitReview(db, a.ctx, "no-such-product", { rating: 5 })).rejects.toMatchObject({ code: "not_found" });
    expect(await submitReview(db, a.ctx, s.product.slug, { rating: 4, body: "Soft and warm" })).toEqual({ status: "pending" });

    // Pending: nothing public, no average.
    expect(await listPublicReviews(db, s.store, s.product.slug)).toEqual({ count: 0, average: null, items: [] });
    const queue = await listReviewsForModeration(db, s.ctx, s.store.id, { status: "pending" });
    expect(queue).toMatchObject({ total: 1, pendingCount: 1 });
    await moderateReview(db, s.ctx, s.store.id, queue.rows[0]!.id, "approved");
    await moderateReview(db, s.ctx, s.store.id, queue.rows[0]!.id, "approved"); // repeat: no change
    const pub = await listPublicReviews(db, s.store, s.product.slug);
    expect(pub).toMatchObject({ count: 1, average: 4 });
    expect(pub.items[0]).toMatchObject({ rating: 4, body: "Soft and warm", displayName: "Asha B." });
    expect(JSON.stringify(pub)).not.toContain(a.email);

    // Editing replaces the one review and hides it again until re-approved.
    await submitReview(db, a.ctx, s.product.slug, { rating: 2, body: "Changed my mind" });
    expect(await db.select().from(productReviews).where(eq(productReviews.accountId, a.ctx.accountId))).toHaveLength(1);
    expect((await listPublicReviews(db, s.store, s.product.slug)).count).toBe(0);
    await moderateReview(db, s.ctx, s.store.id, queue.rows[0]!.id, "hidden");
    expect((await getMyReviewState(db, a.ctx, s.product.slug)).review).toMatchObject({ rating: 2, status: "hidden" });
    expect((await listPublicReviews(db, s.store, s.product.slug)).average).toBeNull();
  });

  it("the average covers approved reviews only", async () => {
    const s = await shop("avg");
    const ids: string[] = [];
    for (const rating of [5, 4, 1]) {
      const b = await verifiedBuyer(s.store);
      const o = await guestOrder(s, b.email);
      await claimGuestOrders(db, b.ctx);
      await deliver(s, o.order.id);
      await submitReview(db, b.ctx, s.product.slug, { rating, body: "" });
      const [r] = await db.select().from(productReviews).where(eq(productReviews.accountId, b.ctx.accountId));
      ids.push(r!.id);
    }
    await moderateReview(db, s.ctx, s.store.id, ids[0]!, "approved");
    await moderateReview(db, s.ctx, s.store.id, ids[1]!, "approved");
    await moderateReview(db, s.ctx, s.store.id, ids[2]!, "hidden");
    expect(await listPublicReviews(db, s.store, s.product.slug)).toMatchObject({ count: 2, average: 4.5 });
  });

  it("moderation needs the permission and stays inside the merchant's own store", async () => {
    const s = await shop("mod");
    const b = await verifiedBuyer(s.store);
    const o = await guestOrder(s, b.email);
    await claimGuestOrders(db, b.ctx);
    await deliver(s, o.order.id);
    await submitReview(db, b.ctx, s.product.slug, { rating: 5, body: "Great" });
    const [r] = await db.select().from(productReviews).where(eq(productReviews.accountId, b.ctx.accountId));
    for (const role of ["staff", "analyst"] as Role[]) {
      await expect(moderateReview(db, asRole(s.ctx, role), s.store.id, r!.id, "approved")).rejects.toMatchObject({ code: "forbidden" });
      await expect(listReviewsForModeration(db, asRole(s.ctx, role), s.store.id)).rejects.toMatchObject({ code: "forbidden" });
    }
    const second = await openStore(s.ctx, "Second Shop");
    await expect(moderateReview(db, s.ctx, second.id, r!.id, "approved")).rejects.toMatchObject({ code: "not_found" });
    expect((await listReviewsForModeration(db, s.ctx, second.id)).total).toBe(0);
    const outsider = await shop("mod2");
    await expect(moderateReview(db, outsider.ctx, s.store.id, r!.id, "approved")).rejects.toMatchObject({ code: "not_found" });
    await expect(moderateReview(db, outsider.ctx, outsider.store.id, r!.id, "approved")).rejects.toMatchObject({ code: "not_found" });
    await expect(listReviewsForModeration(db, outsider.ctx, s.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(moderateReview(db, s.ctx, s.store.id, r!.id, "deleted" as never)).rejects.toMatchObject({ code: "validation" });
    expect((await db.select().from(productReviews).where(eq(productReviews.id, r!.id)))[0]!.status).toBe("pending");
    await moderateReview(db, asRole(s.ctx, "manager"), s.store.id, r!.id, "approved");
    expect((await listPublicReviews(db, s.store, s.product.slug)).count).toBe(1);
    // The same product slug at another store shows nothing.
    expect((await listPublicReviews(db, outsider.store, s.product.slug)).count).toBe(0);
  });

  it("display names never expose the full name", () => {
    expect(reviewDisplayName("Asha Buyer")).toBe("Asha B.");
    expect(reviewDisplayName("  madonna ")).toBe("madonna");
    expect(reviewDisplayName("")).toBe("Customer");
  });
});

describe("consent and deletion request", () => {
  it("the consent switch writes the customer record and an append-only consent record", async () => {
    const s = await shop("cons");
    const a = await verifiedBuyer(s.store);
    expect(await getBuyerMarketingConsent(db, a.ctx)).toBe(false);
    const state = () => currentConsent(db, { tenantId: s.ctx.tenantId, storeId: s.store.id, contact: a.email, channel: "email", purpose: "marketing" });
    expect(await state()).toBe("none");
    await setBuyerMarketingConsent(db, a.ctx, true);
    await setBuyerMarketingConsent(db, a.ctx, true); // repeat changes nothing
    expect(await getBuyerMarketingConsent(db, a.ctx)).toBe(true);
    expect(await state()).toBe("granted");
    await setBuyerMarketingConsent(db, a.ctx, false);
    expect(await state()).toBe("revoked");
    const records = await db.select().from(consentRecords).where(and(eq(consentRecords.storeId, s.store.id), eq(consentRecords.contact, a.email)));
    expect(records.map((r) => r.status).sort()).toEqual(["granted", "revoked"]);
    expect(records.every((r) => r.source === "buyer_account")).toBe(true);
    const [c] = await db.select().from(storeCustomers).where(eq(storeCustomers.id, a.ctx.customerId!));
    expect(c).toMatchObject({ marketingConsent: false, email: a.email });
  });

  it("a deletion request is recorded and reversible; orders and the account stay", async () => {
    const s = await shop("del");
    const a = await verifiedBuyer(s.store);
    const o = await guestOrder(s, a.email);
    await claimGuestOrders(db, a.ctx);
    await setBuyerDeletionRequest(db, a.ctx, true);
    await setBuyerDeletionRequest(db, a.ctx, true);
    const after = (await resolveBuyerSession(db, s.store, a.session.token))!;
    expect(after.deletionRequestedAt).toBeInstanceOf(Date);
    expect((await db.select().from(orders).where(eq(orders.id, o.order.id)))).toHaveLength(1);
    expect((await listBuyerOrders(db, after)).total).toBe(1);
    const detail = await getCustomerDetail(db, s.ctx, s.store.id, a.ctx.customerId!);
    expect(detail.account?.deletionRequestedAt).toBeInstanceOf(Date);
    await setBuyerDeletionRequest(db, a.ctx, false);
    expect((await resolveBuyerSession(db, s.store, a.session.token))!.deletionRequestedAt).toBeNull();
  });
});

describe("merchant customers", () => {
  it("lists, searches and paginates customers of one store with real counts", async () => {
    const s = await shop("cust");
    const a = await verifiedBuyer(s.store, uniq("findme"), "Zara Findable");
    const o1 = await guestOrder(s, a.email, { customer: { name: "Zara Findable", email: a.email, marketingConsent: false } });
    await guestOrder(s, a.email, { customer: { name: "Zara Findable", email: a.email, marketingConsent: false } });
    await guestOrder(s, uniq("guestonly"));
    const all = await listCustomers(db, s.ctx, s.store.id);
    expect(all.total).toBe(2);
    const found = await listCustomers(db, s.ctx, s.store.id, { q: "findme" });
    expect(found.rows).toMatchObject([{ email: a.email, orderCount: 2, hasAccount: true }]);
    expect((await listCustomers(db, s.ctx, s.store.id, { q: "%" })).total).toBe(0);
    expect((await listCustomers(db, s.ctx, s.store.id, { q: "' or 1=1 --" })).total).toBe(0);
    expect((await listCustomers(db, s.ctx, s.store.id, { page: 99 })).page).toBe(1);

    await advanceOrderStatus(db, s.ctx, s.store.id, o1.order.id, "confirmed");
    const d = await getCustomerDetail(db, s.ctx, s.store.id, found.rows[0]!.id);
    expect(d).toMatchObject({ orderCount: 2, emailConsentRecord: "none", account: { emailVerified: true, deletionRequestedAt: null } });
    expect(d.totals).toEqual([{ currency: "INR", totalMinor: 99800, orders: 2 }]);
    expect(d.recentOrders).toHaveLength(2);
    // Staff may see customers but not money totals; analysts have no customer access.
    expect((await getCustomerDetail(db, asRole(s.ctx, "staff"), s.store.id, found.rows[0]!.id)).totals).toBeNull();
    await expect(listCustomers(db, asRole(s.ctx, "analyst"), s.store.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(getCustomerDetail(db, asRole(s.ctx, "analyst"), s.store.id, found.rows[0]!.id)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("another tenant or another store of the same tenant sees nothing", async () => {
    const s = await shop("cust2");
    const a = await verifiedBuyer(s.store);
    const second = await openStore(s.ctx, "Second Shop");
    const outsider = await shop("cust3");
    expect((await listCustomers(db, s.ctx, second.id)).total).toBe(0);
    await expect(getCustomerDetail(db, s.ctx, second.id, a.ctx.customerId!)).rejects.toMatchObject({ code: "not_found" });
    await expect(listCustomers(db, outsider.ctx, s.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getCustomerDetail(db, outsider.ctx, s.store.id, a.ctx.customerId!)).rejects.toMatchObject({ code: "not_found" });
    await expect(getCustomerDetail(db, outsider.ctx, outsider.store.id, a.ctx.customerId!)).rejects.toMatchObject({ code: "not_found" });
    await expect(getCustomerDetail(db, s.ctx, s.store.id, "nope")).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("database-level isolation of buyer tables", () => {
  it("rows cannot point at an account, product or order of another store", async () => {
    const s = await shop("fk");
    const second = await openStore(s.ctx, "Second Shop");
    const foreign = await addProduct(s.ctx, second, "Foreign Hat", 1000);
    const a = await verifiedBuyer(s.store);
    const o = await guestOrder(s, uniq("fk"));
    const wrong = { tenantId: s.ctx.tenantId, storeId: second.id, accountId: a.ctx.accountId };
    await expect(db.insert(buyerSessions).values({ id: "x".repeat(64), ...wrong, expiresAt: new Date(Date.now() + 1000) })).rejects.toThrow();
    await expect(db.insert(buyerAddresses).values({ ...wrong, recipientName: "X", line1: "1 St", city: "C", postalCode: "123", country: "IN" })).rejects.toThrow();
    await expect(db.insert(buyerTokens).values({ ...wrong, purpose: "email_verify", tokenHash: "h".repeat(64), email: a.email, expiresAt: new Date() })).rejects.toThrow();
    await expect(db.insert(wishlistItems).values({ ...wrong, productId: foreign.product.id })).rejects.toThrow();
    await expect(db.insert(wishlistItems).values({ tenantId: s.ctx.tenantId, storeId: s.store.id, accountId: a.ctx.accountId, productId: foreign.product.id })).rejects.toThrow();
    await expect(db.insert(buyerOrderLinks).values({ ...wrong, orderId: o.order.id, source: "signed_in" })).rejects.toThrow();
    await expect(db.insert(buyerCancelRequests).values({ ...wrong, orderId: o.order.id })).rejects.toThrow();
    await expect(db.insert(productReviews).values({ ...wrong, productId: foreign.product.id, orderId: o.order.id, rating: 5, displayName: "X" })).rejects.toThrow();
    await expect(db.insert(productReviews).values({ tenantId: s.ctx.tenantId, storeId: s.store.id, accountId: a.ctx.accountId, productId: s.product.id, orderId: o.order.id, rating: 9, displayName: "X" })).rejects.toThrow();
    await expect(db.insert(buyerAccounts).values({ tenantId: s.ctx.tenantId, storeId: s.store.id, email: a.email, name: "Dup", passwordHash: "x" })).rejects.toThrow();
  });
});
