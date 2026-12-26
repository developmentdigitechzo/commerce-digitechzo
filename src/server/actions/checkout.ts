"use server";

/**
 * PUBLIC storefront server actions (cart quote, place order, order lookup). No user session exists:
 * the store is resolved from the slug on the server, never from a browser-supplied id. Every action
 * is rate limited per IP, validates payload size and shape before touching the database, and returns
 * safe messages only (internal errors become a reference id).
 */
import { logger } from "@/server/logging";
import { headers } from "next/headers";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { payments } from "@/server/db/schema";
import { and, eq } from "drizzle-orm";
import { isLookupSlug } from "@/lib/storefront-routing";
import { fakePaymentProvider, fakeProviderAvailable } from "@/server/payments";
import { confirmOnlinePayment } from "@/server/modules/order-payments";
import { MAX_LINE_QUANTITY, MAX_LINES, MAX_MINOR } from "@/server/modules/order-core";
import { CartNotOrderableError, quoteCart, type Quote } from "@/server/modules/order-quote";
import {
  getOrderByAccessToken,
  getOrderForBuyer,
  orderIdForAccessToken,
  placeOrder,
  toLimitedBuyerView,
  type BuyerOrderView,
  type LimitedBuyerOrderView,
} from "@/server/modules/orders";
import { requestReturnByToken } from "@/server/modules/order-returns";
import { isDomainError } from "@/server/modules/errors";
import { getPublicStoreBySlug } from "@/server/modules/stores";
import { checkoutLimiters } from "@/server/security/public-limiters";
import { clientIp, type RateLimiter } from "@/server/security/rate-limit";
import { newTraceId } from "@/server/security/crypto";
import { getBuyer } from "@/server/auth/buyer-session";
import { linkOrderToBuyer } from "@/server/modules/buyer-account";

export type PublicResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; code: string; fieldErrors?: Record<string, string>; quote?: Quote };

/** NUL and other control characters (including newlines) are rejected in every public string before any module sees them. */
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/;
const short = (n: number) => z.string().max(n).refine((v) => !CONTROL.test(v), "Remove control characters.");

const slugSchema = z.string().max(63).regex(/^[a-z0-9-]+$/);
const linesSchema = z
  .array(z.object({ variantId: short(40), quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY) }))
  .min(1)
  .max(MAX_LINES);

const couponSchema = short(40).optional();
const optionIdSchema = short(40).optional();
const quoteInput = z.object({
  slug: slugSchema,
  lines: linesSchema,
  couponCode: couponSchema,
  destination: z.object({ country: short(2), stateCode: short(4).optional(), postalCode: short(20).optional() }).optional(),
  shippingOptionId: optionIdSchema,
  paymentMethod: z.enum(["cod", "online"]).optional(),
  contact: z.object({ email: short(254).optional(), phone: short(40).optional() }).optional(),
});
const placeInput = z.object({
  slug: slugSchema,
  idempotencyKey: short(128).refine((v) => v.length >= 8, "Too short."),
  lines: linesSchema,
  customer: z.object({ name: short(100), email: short(254).optional(), phone: short(40).optional(), marketingConsent: z.boolean() }),
  shippingAddress: z.object({
    line1: short(200),
    line2: short(200).optional(),
    city: short(100),
    state: short(100).optional(),
    stateCode: short(4).optional(),
    postalCode: short(20),
    country: short(2),
  }).optional(),
  paymentMethod: z.enum(["cod", "online"]),
  couponCode: couponSchema,
  shippingOptionId: optionIdSchema,
  expectedTotalMinor: z.number().int().min(0).max(MAX_MINOR).optional(),
});
const lookupInput = z.object({ slug: slugSchema, orderNumber: z.union([z.number().int(), short(12)]), proof: short(254) });
const tokenInput = z.object({ slug: slugSchema, token: short(64) });
const returnRequestInput = z.object({
  slug: slugSchema,
  token: short(64),
  items: z.array(z.object({ orderItemId: short(40), quantity: z.number().int().min(1).max(1000) })).min(1).max(30),
  reason: z.string().max(500).refine((v) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(v), "Remove control characters."),
  resolution: z.enum(["refund", "exchange"]),
  idempotencyKey: short(128).refine((v) => v.length >= 8, "Too short."),
});

async function limited(limiter: RateLimiter): Promise<boolean> {
  return limiter.takeAsync(clientIp(await headers()));
}

const tooMany: PublicResult<never> = { ok: false, code: "rate_limited", message: "Too many requests. Please wait a moment and try again." };
const badRequest: PublicResult<never> = { ok: false, code: "validation", message: "That request was not valid. Refresh the page and try again." };

function fail(e: unknown): PublicResult<never> {
  if (e instanceof CartNotOrderableError) return { ok: false, code: "cart_changed", message: e.message, quote: e.quote };
  if (isDomainError(e)) return { ok: false, code: e.code, message: e.message, fieldErrors: e.fieldErrors };
  const ref = newTraceId();
  logger.error("checkout action failed", { ref, error: e });
  return { ok: false, code: "internal", message: `Something failed on our side. Please try again; if it keeps happening contact the store and mention reference ${ref}.` };
}

async function storeFor(slug: string) {
  if (!isLookupSlug(slug)) return null;
  return getPublicStoreBySlug(await getDb(), slug);
}

const notFound: PublicResult<never> = { ok: false, code: "not_found", message: "Store not found." };

export async function quoteCartAction(input: unknown): Promise<PublicResult<Quote>> {
  if (!(await limited(checkoutLimiters.quote))) return tooMany;
  const p = quoteInput.safeParse(input);
  if (!p.success) return badRequest;
  try {
    const store = await storeFor(p.data.slug);
    if (!store) return notFound;
    const { slug: _slug, lines, ...options } = p.data;
    void _slug;
    return { ok: true, data: await quoteCart(await getDb(), store.id, lines, options) };
  } catch (e) {
    return fail(e);
  }
}

export interface PlacedOrderDto {
  /** The unguessable order link token. Returned ONLY by the first successful call, never stored raw. A replay of the same checkout returns "" (the first response still holds the live link). */
  accessToken: string;
  orderNumber: number;
  paymentMethod: "cod" | "online";
  paymentStatus: string;
  totalMinor: number;
  currency: string;
  replayed: boolean;
}

export async function placeOrderAction(input: unknown): Promise<PublicResult<PlacedOrderDto>> {
  if (!(await limited(checkoutLimiters.place))) return tooMany;
  const p = placeInput.safeParse(input);
  if (!p.success) return badRequest;
  try {
    const store = await storeFor(p.data.slug);
    if (!store) return notFound;
    const { slug: _slug, ...rest } = p.data;
    void _slug;
    const placed = await placeOrder(await getDb(), { ...rest, storeId: store.id });
    // Signed-in shopper: the order goes straight into their order history. Never fails the order itself.
    try {
      const buyer = await getBuyer(store);
      if (buyer) await linkOrderToBuyer(await getDb(), buyer, placed.order.id);
    } catch (e) {
      logger.warn("could not attach the order to the buyer account", { ref: newTraceId(), error: e });
    }
    return {
      ok: true,
      data: {
        accessToken: placed.accessToken,
        orderNumber: placed.order.orderNumber,
        paymentMethod: placed.order.paymentMethod as "cod" | "online",
        paymentStatus: placed.payment.status,
        totalMinor: placed.order.totalMinor,
        currency: placed.order.currency,
        replayed: placed.replayed,
      },
    };
  } catch (e) {
    return fail(e);
  }
}

export interface BuyerOrderDto extends Omit<LimitedBuyerOrderView, "placedAt" | "cancelledAt" | "timeline" | "paymentDeadline" | "deliveredAt" | "returns" | "returnPolicy"> {
  deliveredAt: string | null;
  returns: (Omit<BuyerOrderView["returns"][number], "createdAt"> & { createdAt: string })[];
  returnPolicy: Omit<BuyerOrderView["returnPolicy"], "until"> & { until: string | null };
  /** Null on the guessable fallback lookup: it never returns the buyer's name or address. */
  contactName: string | null;
  shippingAddress: BuyerOrderView["shippingAddress"] | null;
  placedAt: string;
  cancelledAt: string | null;
  paymentDeadline: string | null;
  timeline: { status: string | null; paymentStatus: string | null; at: string }[];
  /** True only in development with the fake provider while an online payment is still pending. */
  testPaymentAvailable: boolean;
}

function toDto(v: BuyerOrderView | LimitedBuyerOrderView): BuyerOrderDto {
  const full = "contactName" in v ? v : null;
  return {
    ...v,
    contactName: full?.contactName ?? null,
    shippingAddress: full?.shippingAddress ?? null,
    placedAt: v.placedAt.toISOString(),
    cancelledAt: v.cancelledAt?.toISOString() ?? null,
    paymentDeadline: v.paymentDeadline?.toISOString() ?? null,
    deliveredAt: v.deliveredAt?.toISOString() ?? null,
    returns: v.returns.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    returnPolicy: { ...v.returnPolicy, until: v.returnPolicy.until?.toISOString() ?? null },
    timeline: v.timeline.map((t) => ({ ...t, at: t.at.toISOString() })),
    testPaymentAvailable: v.paymentMethod === "online" && v.paymentStatus === "awaiting_payment" && v.status !== "cancelled" && fakeProviderAvailable(),
  };
}

/** The buyer's order page: the unguessable link token IS the proof. Wrong, missing and foreign tokens look identical. */
export async function lookupOrderByTokenAction(input: unknown): Promise<PublicResult<BuyerOrderDto>> {
  if (!(await limited(checkoutLimiters.token))) return tooMany;
  const p = tokenInput.safeParse(input);
  if (!p.success) return notFoundOrder;
  try {
    const store = await storeFor(p.data.slug);
    if (!store) return notFoundOrder;
    return { ok: true, data: toDto(await getOrderByAccessToken(await getDb(), store.id, p.data.token)) };
  } catch (e) {
    return fail(e);
  }
}

const notFoundOrder: PublicResult<never> = { ok: false, code: "not_found", message: "We could not find an order with those details." };

/**
 * Buyer return request. The order link token is the proof (same as the order page); the service checks
 * the merchant's return window and quantities, and a repeat with the same key returns the first request.
 */
export async function requestReturnAction(input: unknown): Promise<PublicResult<BuyerOrderDto>> {
  if (!(await limited(checkoutLimiters.place))) return tooMany;
  const p = returnRequestInput.safeParse(input);
  if (!p.success) return badRequest;
  try {
    const store = await storeFor(p.data.slug);
    if (!store) return notFoundOrder;
    const db = await getDb();
    const { slug: _slug, token, ...rest } = p.data;
    void _slug;
    await requestReturnByToken(db, store.id, token, rest);
    return { ok: true, data: toDto(await getOrderByAccessToken(db, store.id, token)) };
  } catch (e) {
    return fail(e);
  }
}

/**
 * FALLBACK for a buyer who lost the link: order number + the email or phone used at checkout. Strictly
 * rate limited, the same answer for every miss, and the result is limited to status and totals (no name,
 * no address), so guessing it never exposes personal data.
 */
export async function lookupOrderAction(input: unknown): Promise<PublicResult<BuyerOrderDto>> {
  if (!(await limited(checkoutLimiters.lookup))) return tooMany;
  const p = lookupInput.safeParse(input);
  if (!p.success) return badRequest;
  try {
    const store = await storeFor(p.data.slug);
    if (!store) return notFoundOrder;
    return { ok: true, data: toDto(toLimitedBuyerView(await getOrderForBuyer(await getDb(), store.id, p.data.orderNumber, p.data.proof))) };
  } catch (e) {
    return fail(e);
  }
}

/**
 * DEVELOPMENT ONLY. Stands in for "the payment provider called us back" using the fake provider, so
 * the awaiting-payment -> paid flow can be seen locally. Refuses in production. The order is still
 * only marked paid through confirmOnlinePayment's verification.
 */
export async function simulateTestPaymentAction(input: unknown): Promise<PublicResult<BuyerOrderDto>> {
  if (!fakeProviderAvailable()) return { ok: false, code: "unavailable", message: "Test payments are not available." };
  if (!(await limited(checkoutLimiters.simulate))) return tooMany;
  const p = tokenInput.safeParse(input);
  if (!p.success) return notFoundOrder;
  try {
    const store = await storeFor(p.data.slug);
    if (!store) return notFoundOrder;
    const db = await getDb();
    const orderId = await orderIdForAccessToken(db, store.id, p.data.token); // proof check
    const [pay] = await db
      .select({ reference: payments.providerReference })
      .from(payments)
      .where(and(eq(payments.tenantId, store.tenantId), eq(payments.storeId, store.id), eq(payments.orderId, orderId), eq(payments.provider, "fake")))
      .limit(1);
    if (!pay?.reference) return { ok: false, code: "not_found", message: "There is no pending test payment for this order." };
    const evidence = fakePaymentProvider.issueConfirmation(pay.reference, { outcome: "paid" });
    await confirmOnlinePayment(db, { storeId: store.id, provider: "fake", evidence });
    return { ok: true, data: toDto(await getOrderByAccessToken(db, store.id, p.data.token)) };
  } catch (e) {
    return fail(e);
  }
}
