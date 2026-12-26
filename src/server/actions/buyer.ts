"use server";

/**
 * Buyer (shopper) account actions for the public storefront. The store is resolved on the server from the
 * slug; the buyer from the store-scoped cookie. Nothing identifying is read from the request body. Every
 * action is rate limited (shared across processes when RATE_LIMIT_STORE=database) and returns safe messages.
 */
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import type { Store } from "@/server/db/schema";
import { isLookupSlug } from "@/lib/storefront-routing";
import { buyerLinkBase, clearBuyerCookie, getBuyer, readBuyerToken, setBuyerCookie, storeBasePath } from "@/server/auth/buyer-session";
import { devMailInboxEnabled, emailDeliveryState } from "@/server/email/provider";
import {
  buyerSignIn,
  buyerSignOut,
  buyerSignUp,
  buyerVerifyEmail,
  changeBuyerPassword,
  requestBuyerPasswordReset,
  resetBuyerPassword,
  setBuyerDeletionRequest,
  setBuyerMarketingConsent,
  updateBuyerProfile,
  type BuyerContext,
} from "@/server/modules/buyer-auth";
import {
  deleteBuyerAddress,
  listWishlistSlugs,
  reorderLines,
  requestBuyerReturn,
  requestOrderCancel,
  saveBuyerAddress,
  setDefaultBuyerAddress,
  setWishlist,
} from "@/server/modules/buyer-account";
import { kickEmailOutbox, latestDevMail } from "@/server/modules/email-outbox";
import { DomainError, isDomainError } from "@/server/modules/errors";
import { quoteCart } from "@/server/modules/order-quote";
import { submitReview } from "@/server/modules/reviews";
import { listPublicProducts, type PublicProductCard } from "@/server/modules/storefront";
import { getPublicStoreBySlug } from "@/server/modules/stores";
import { checkoutLimiters } from "@/server/security/public-limiters";
import { buyerLimiters } from "@/server/security/buyer-limiters";
import { clientIp, type RateLimiter } from "@/server/security/rate-limit";
import { formValues, toFormState, type FormState } from "./result";

const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};

async function ip(): Promise<string> {
  return clientIp(await headers());
}
async function take(limiter: RateLimiter, key: string) {
  if (!(await limiter.takeAsync(key))) throw new DomainError("rate_limited", TOO_MANY);
}

/** Published native store for the slug, or a not_found error (draft, paused and unknown stores look the same). */
async function openStore(slug: string): Promise<Store> {
  const store = isLookupSlug(slug) ? await getPublicStoreBySlug(await getDb(), slug) : null;
  if (!store || store.status !== "active") throw new DomainError("not_found", "Store not found.");
  return store;
}

async function signedIn(slug: string): Promise<{ store: Store; buyer: BuyerContext; base: string }> {
  const store = await openStore(slug);
  const buyer = await getBuyer(store);
  if (!buyer) throw new DomainError("unauthenticated", "Please sign in again.");
  await take(buyerLimiters.writePerAccount, buyer.accountId);
  return { store, buyer, base: await storeBasePath(store) };
}

/** Only a plain path inside the store is accepted as a post-sign-in destination. */
function safeNext(raw: string): string {
  return /^\/[A-Za-z0-9/_-]{0,200}$/.test(raw) && !raw.startsWith("//") ? raw : "/account";
}

/* -------------------------------------------------------------------- auth */

export async function buyerSignUpAction(_p: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["name", "email", "phone"]);
  try {
    const store = await openStore(str(fd, "slug"));
    if (emailDeliveryState() === "not_configured") {
      throw new DomainError("unavailable", "Accounts are not available yet because this store cannot send confirmation emails. You can still order as a guest.");
    }
    const email = values.email!.trim().toLowerCase().slice(0, 254);
    await take(buyerLimiters.signupPerIp, await ip());
    await take(buyerLimiters.signupPerEmail, `${store.id}|${email}`);
    const db = await getDb();
    await buyerSignUp(db, store, { name: values.name, email, phone: values.phone, password: str(fd, "password") }, await buyerLinkBase(store));
    await kickEmailOutbox(db);
    const data: Record<string, string> = {};
    if (devMailInboxEnabled()) {
      // Test mode only (fake email provider + developer inbox switched on): nothing is really emailed, so show the link.
      const mail = await latestDevMail(db, email, "buyer_email_verify");
      const link = mail?.preview ? /https?:\/\/\S+/.exec(mail.preview)?.[0] : undefined;
      if (link) data.testLink = link;
    }
    return {
      ok: true,
      message: "Almost done. We have queued an email to that address with a link to confirm it. Open the link and enter your password to finish. If you already have an account here, the email says so instead.",
      data,
    };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function buyerSignInAction(_p: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["email"]);
  let dest = "";
  try {
    const store = await openStore(str(fd, "slug"));
    const email = values.email!.trim().toLowerCase().slice(0, 254);
    const addr = await ip();
    await take(buyerLimiters.loginPerIp, addr);
    await take(buyerLimiters.loginPerEmail, `${addr}|${store.id}|${email}`);
    await take(buyerLimiters.loginPerAccount, `${store.id}|${email}`);
    const db = await getDb();
    let session;
    try {
      session = await buyerSignIn(db, store, { email, password: str(fd, "password") }, await buyerLinkBase(store));
    } finally {
      await kickEmailOutbox(db); // a fresh confirmation link may have been queued
    }
    const previous = await readBuyerToken(store);
    if (previous) await buyerSignOut(db, store, previous);
    await setBuyerCookie(store, session.token, session.expiresAt);
    dest = `${await storeBasePath(store)}${safeNext(str(fd, "next"))}`;
  } catch (e) {
    return toFormState(e, values);
  }
  // No server redirect: on a store's own address the app path differs from the browser path (src/proxy.ts
  // rewrites it), so the browser navigates itself.
  return { ok: true, data: { go: dest } };
}

export async function buyerSignOutAction(_p: FormState, fd: FormData): Promise<FormState> {
  let dest = "/";
  try {
    const store = await openStore(str(fd, "slug"));
    const token = await readBuyerToken(store);
    if (token) await buyerSignOut(await getDb(), store, token);
    await clearBuyerCookie(store);
    dest = `${await storeBasePath(store)}/account/login?reason=signed-out`;
  } catch (e) {
    if (!isDomainError(e)) throw e;
  }
  // No server redirect: on a store's own address the app path differs from the browser path (src/proxy.ts
  // rewrites it), so the browser navigates itself.
  return { ok: true, data: { go: dest } };
}

export async function buyerVerifyAction(_p: FormState, fd: FormData): Promise<FormState> {
  let dest = "";
  try {
    const store = await openStore(str(fd, "slug"));
    await take(buyerLimiters.tokenPerIp, await ip());
    const db = await getDb();
    const session = await buyerVerifyEmail(db, store, str(fd, "token"), str(fd, "password"));
    await setBuyerCookie(store, session.token, session.expiresAt);
    dest = `${await storeBasePath(store)}/account?welcome=1`;
  } catch (e) {
    return toFormState(e);
  }
  // No server redirect: on a store's own address the app path differs from the browser path (src/proxy.ts
  // rewrites it), so the browser navigates itself.
  return { ok: true, data: { go: dest } };
}

const FORGOT_MESSAGE = "If an account exists for that address at this store, we have queued an email with a link to choose a new password. The link works once and expires in 1 hour.";

export async function buyerForgotAction(_p: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["email"]);
  try {
    const store = await openStore(str(fd, "slug"));
    const email = values.email!.trim().toLowerCase().slice(0, 254);
    await take(buyerLimiters.resetPerIp, await ip());
    await take(buyerLimiters.resetPerEmail, `${store.id}|${email}`);
    const db = await getDb();
    await requestBuyerPasswordReset(db, store, email, await buyerLinkBase(store));
    await kickEmailOutbox(db);
    return { ok: true, message: FORGOT_MESSAGE, values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function buyerResetAction(_p: FormState, fd: FormData): Promise<FormState> {
  let dest = "";
  try {
    const store = await openStore(str(fd, "slug"));
    await take(buyerLimiters.tokenPerIp, await ip());
    const password = str(fd, "password");
    if (password !== str(fd, "confirm")) throw new DomainError("validation", "Please correct the highlighted fields.", { confirm: "The two passwords do not match." });
    const db = await getDb();
    await resetBuyerPassword(db, store, str(fd, "token"), password);
    await kickEmailOutbox(db);
    await clearBuyerCookie(store);
    dest = `${await storeBasePath(store)}/account/login?reason=password-reset`;
  } catch (e) {
    return toFormState(e);
  }
  // No server redirect: on a store's own address the app path differs from the browser path (src/proxy.ts
  // rewrites it), so the browser navigates itself.
  return { ok: true, data: { go: dest } };
}

/* ----------------------------------------------------------------- profile */

export async function buyerProfileAction(_p: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["name", "phone"]);
  try {
    const { buyer, base } = await signedIn(str(fd, "slug"));
    await updateBuyerProfile(await getDb(), buyer, { name: values.name, phone: values.phone });
    revalidatePath(`${base}/account`, "layout");
    return { ok: true, message: "Your details are saved.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function buyerPasswordAction(_p: FormState, fd: FormData): Promise<FormState> {
  try {
    const { store, buyer } = await signedIn(str(fd, "slug"));
    await take(buyerLimiters.loginPerEmail, `${await ip()}|${store.id}|${buyer.email}`);
    await take(buyerLimiters.loginPerAccount, `${store.id}|${buyer.email}`);
    const next = str(fd, "next");
    if (next !== str(fd, "confirm")) throw new DomainError("validation", "Please correct the highlighted fields.", { confirm: "The two passwords do not match." });
    const db = await getDb();
    await changeBuyerPassword(db, store, buyer, { current: str(fd, "current"), next }, (await readBuyerToken(store)) ?? "");
    await kickEmailOutbox(db);
    return { ok: true, message: "Password changed. Your other devices were signed out." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function buyerConsentAction(_p: FormState, fd: FormData): Promise<FormState> {
  try {
    const { buyer, base } = await signedIn(str(fd, "slug"));
    const on = await setBuyerMarketingConsent(await getDb(), buyer, str(fd, "marketing") === "on");
    revalidatePath(`${base}/account/profile`);
    return { ok: true, message: on ? "You will receive news and offers from this store by email." : "You will not receive news and offers from this store.", values: { marketing: on ? "on" : "" } };
  } catch (e) {
    return toFormState(e);
  }
}

export async function buyerDeletionAction(_p: FormState, fd: FormData): Promise<FormState> {
  try {
    const { buyer, base } = await signedIn(str(fd, "slug"));
    const want = str(fd, "intent") === "request";
    if (want && str(fd, "confirm").trim().toUpperCase() !== "DELETE") throw new DomainError("validation", "Type DELETE to confirm.", { confirm: "Type DELETE to confirm." });
    await setBuyerDeletionRequest(await getDb(), buyer, want);
    revalidatePath(`${base}/account/profile`);
    return { ok: true, message: want ? "Your deletion request is recorded. The store will handle it; your account keeps working until then." : "Your deletion request is withdrawn." };
  } catch (e) {
    return toFormState(e);
  }
}

/* --------------------------------------------------------------- addresses */

const ADDRESS_KEYS = ["recipientName", "phone", "line1", "line2", "city", "state", "postalCode", "country"];

export async function buyerAddressSaveAction(_p: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ADDRESS_KEYS);
  let dest = "";
  try {
    const { buyer, base } = await signedIn(str(fd, "slug"));
    await saveBuyerAddress(await getDb(), buyer, { ...values, isDefault: str(fd, "isDefault") === "on" }, str(fd, "addressId") || undefined);
    revalidatePath(`${base}/account/addresses`);
    dest = `${base}/account/addresses?saved=1`;
  } catch (e) {
    return toFormState(e, values);
  }
  // No server redirect: on a store's own address the app path differs from the browser path (src/proxy.ts
  // rewrites it), so the browser navigates itself.
  return { ok: true, data: { go: dest } };
}

export async function buyerAddressChangeAction(_p: FormState, fd: FormData): Promise<FormState> {
  try {
    const { buyer, base } = await signedIn(str(fd, "slug"));
    const db = await getDb();
    const remove = str(fd, "intent") === "delete";
    if (remove) await deleteBuyerAddress(db, buyer, str(fd, "addressId"));
    else await setDefaultBuyerAddress(db, buyer, str(fd, "addressId"));
    revalidatePath(`${base}/account/addresses`);
    return { ok: true, message: remove ? "Address removed." : "Default address updated." };
  } catch (e) {
    return toFormState(e);
  }
}

/* ------------------------------------------------------------------ orders */

export async function buyerCancelRequestAction(_p: FormState, fd: FormData): Promise<FormState> {
  try {
    const { buyer, base } = await signedIn(str(fd, "slug"));
    const n = str(fd, "orderNumber");
    await requestOrderCancel(await getDb(), buyer, n, str(fd, "reason"));
    revalidatePath(`${base}/account/orders/${n}`);
    return { ok: true, message: "Your cancellation request was sent to the store. The order is NOT cancelled until the store confirms it." };
  } catch (e) {
    return toFormState(e);
  }
}

export type BuyerResult<T> = { ok: true; data: T } | { ok: false; message: string; code: string };

function fail(e: unknown): BuyerResult<never> {
  const s = toFormState(e);
  return { ok: false, message: s.message ?? "Something went wrong.", code: isDomainError(e) ? e.code : "internal" };
}

/** Return request from the signed-in order page. The service checks ownership, the window and the quantities. */
export async function buyerReturnAction(input: { slug: string; orderNumber: number; items: { orderItemId: string; quantity: number }[]; reason: string; resolution: "refund" | "exchange"; idempotencyKey: string }): Promise<BuyerResult<null>> {
  try {
    await take(checkoutLimiters.place, await ip());
    const { buyer } = await signedIn(String(input?.slug ?? ""));
    await requestBuyerReturn(await getDb(), buyer, Number(input?.orderNumber), { items: input?.items, reason: input?.reason, resolution: input?.resolution, idempotencyKey: input?.idempotencyKey });
    return { ok: true, data: null };
  } catch (e) {
    return fail(e);
  }
}

/** "Buy again": lines of a past order that can be bought NOW (re-quoted from the live catalogue; old prices are never reused). */
export async function buyerBuyAgainAction(input: { slug: string; orderNumber: number }): Promise<BuyerResult<{ lines: { variantId: string; quantity: number }[]; skipped: number }>> {
  try {
    const { store, buyer } = await signedIn(String(input?.slug ?? ""));
    const db = await getDb();
    const wanted = await reorderLines(db, buyer, Number(input?.orderNumber));
    if (wanted.length === 0) return { ok: true, data: { lines: [], skipped: 0 } };
    const quote = await quoteCart(db, store.id, wanted);
    const lines = quote.lines
      .map((l) => (l.problem?.code === "insufficient_stock" && l.problem.available ? { variantId: l.variantId, quantity: l.problem.available } : l.problem ? null : { variantId: l.variantId, quantity: l.quantity }))
      .filter((l): l is { variantId: string; quantity: number } => l !== null);
    return { ok: true, data: { lines, skipped: wanted.length - lines.length } };
  } catch (e) {
    return fail(e);
  }
}

/* ---------------------------------------------------------------- wishlist */

export async function buyerWishlistStateAction(input: { slug: string }): Promise<BuyerResult<{ signedIn: boolean; slugs: string[] }>> {
  try {
    if (!(await buyerLimiters.readPerIp.takeAsync(await ip()))) return { ok: false, code: "rate_limited", message: TOO_MANY };
    const store = await openStore(String(input?.slug ?? ""));
    const buyer = await getBuyer(store);
    if (!buyer) return { ok: true, data: { signedIn: false, slugs: [] } };
    return { ok: true, data: { signedIn: true, slugs: await listWishlistSlugs(await getDb(), buyer) } };
  } catch (e) {
    return fail(e);
  }
}

export async function buyerWishlistToggleAction(input: { slug: string; productSlug: string; on: boolean }): Promise<BuyerResult<{ on: boolean }>> {
  try {
    const { buyer, base } = await signedIn(String(input?.slug ?? ""));
    const on = await setWishlist(await getDb(), buyer, String(input?.productSlug ?? "").slice(0, 80), input?.on === true);
    revalidatePath(`${base}/account/wishlist`);
    return { ok: true, data: { on } };
  } catch (e) {
    return fail(e);
  }
}

/** Recently viewed (the list of slugs lives only in the shopper's browser): current cards for up to 8 products. */
export async function buyerProductCardsAction(input: { slug: string; slugs: string[] }): Promise<BuyerResult<{ items: PublicProductCard[] }>> {
  try {
    if (!(await buyerLimiters.readPerIp.takeAsync(await ip()))) return { ok: false, code: "rate_limited", message: TOO_MANY };
    const store = await openStore(String(input?.slug ?? ""));
    const slugs = (Array.isArray(input?.slugs) ? input.slugs : []).filter((s): s is string => typeof s === "string" && /^[a-z0-9-]{1,80}$/.test(s)).slice(0, 8);
    if (slugs.length === 0) return { ok: true, data: { items: [] } };
    const page = await listPublicProducts(await getDb(), store, { slugs, pageSize: 8 });
    const order = new Map(slugs.map((s, i) => [s, i]));
    return { ok: true, data: { items: [...page.items].sort((a, b) => (order.get(a.slug) ?? 0) - (order.get(b.slug) ?? 0)) } };
  } catch (e) {
    return fail(e);
  }
}

/* ----------------------------------------------------------------- reviews */

export async function buyerReviewAction(_p: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["rating", "body"]);
  try {
    const { buyer } = await signedIn(str(fd, "slug"));
    await submitReview(await getDb(), buyer, str(fd, "productSlug"), { rating: Number(values.rating), body: values.body });
    return { ok: true, message: "Thank you. Your review was sent to the store and appears here once the store approves it.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}
