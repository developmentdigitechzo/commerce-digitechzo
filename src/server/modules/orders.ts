/**
 * Orders for native stores.
 *
 * Public (no user context; the store id is the only identity, tenant is derived from it):
 *   quoteCart (order-quote.ts), placeOrder, getOrderForBuyer.
 * Merchant (TenantContext + authorize): listOrders, getOrder, advanceOrderStatus, cancelOrder,
 *   markCashCollected, recordRefund; settings live in order-settings.ts.
 * Trusted server flow: confirmOnlinePayment (order-payments.ts).
 *
 * Truthfulness: cash on delivery -> payment "pay_on_delivery"; online -> "awaiting_payment" until a
 * verified confirmation. Totals are recomputed from the catalogue inside the transaction. Stock is
 * taken atomically through the shared ledger path, so the last unit can be sold only once.
 */
import { createHash } from "node:crypto";
import { PICKUP_ADDRESS_LINE, isPickup } from "@/lib/pickup-words";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { indiaStateName, isIndiaStateCode } from "@/lib/india-states";
import { formatMinor } from "@/lib/money";
import { appBaseUrl } from "@/server/email/links";
import { oneLine } from "@/server/email/templates";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import {
  products,
  variants,
  orderEvents,
  orderItems,
  orderReturnItems,
  orderReturns,
  orderTaxLines,
  orders,
  payments,
  storeCommerceSettings,
  storeCustomers,
  stores,
  type InvoiceSeller,
  type Order,
  type OrderEvent,
  type OrderItem,
  type OrderNote,
  type OrderReturn,
  type OrderReturnItem,
  type OrderShippingMethod,
  type OrderTaxLine,
  type Refund,
  type OrderStatus,
  type Payment,
  type ShippingAddress,
  type StoreCustomer,
} from "@/server/db/schema";
import { getPaymentProvider, onlinePaymentProviderId } from "@/server/payments";
import { randomToken } from "@/server/security/crypto";
import { findOrderByAccessToken, hashAccessToken, lookupNotFound, nativeStoreRow } from "./order-access";
import { listReturnsForOrder, returnEligibility, type ReturnEligibility, type ReturnWithItems } from "./order-returns";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { applyStockDelta } from "./catalogue";
import { redeemDiscountInTx } from "./discounts";
import { enqueueEmail } from "./email-outbox";
import { DomainError } from "./errors";
import { listOrderNotes } from "./order-notes";
import { listRefundsForOrder, recordRefundInTx, storeMailInfo } from "./order-refunds";
import { phoneForms } from "@/lib/phone";
import { summarizeTax } from "./pricing-engine";
import {
  MAX_MINOR,
  appendOrderEvent,
  asDb,
  assertUuid,
  auditOrder,
  cancelOrderInTx,
  emitOrderEvent,
  escapeLike,
  isUniqueViolation,
  merchantNativeStore,
  PAYMENT_EXPIRED_REASON,
  parse,
} from "./order-core";
import { effectiveExpiryMinutes, ensureCommerceSettings, readCommerceSettings } from "./order-settings";
import {
  CartNotOrderableError,
  cartLinesSchema,
  loadOrderableStore,
  mergeCartLines,
  methodsAvailable,
  PICKUP_OPTION_ID,
  priceCart,
  type Quote,
  type StoreForOrders,
} from "./order-quote";
import { assertTransition, orderTransitions, paymentTransitions } from "./state-machines";
import { bumpCounter } from "./usage";
import { visibleText } from "./validation";

/* ------------------------------------------------------------ validation */

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Email is too long.")
  .refine((v) => z.email().safeParse(v).success, "Enter a valid email address.");

const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s().-]/g, ""))
  .refine((v) => /^\+?[0-9]{7,15}$/.test(v), "Enter a valid phone number (7 to 15 digits).");

/** Free text from buyers/merchants must never carry control characters (a NUL makes Postgres throw). */
const CONTROL = /[\u0000-\u001f\u007f]/;
const plainText = (max: number) => z.string().trim().max(max).refine((v) => !CONTROL.test(v), "Remove special control characters.");

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const customerInput = z
  .object({
    name: visibleText(2, 100, "Enter your name."),
    email: z.preprocess(blankToUndefined, emailSchema.optional()),
    phone: z.preprocess(blankToUndefined, phoneSchema.optional()),
    marketingConsent: z.boolean().default(false),
  })
  .refine((c) => Boolean(c.email || c.phone), { message: "Enter an email address or a phone number.", path: ["email"] });

const addressInput = z.object({
  line1: visibleText(3, 200, "Enter the street address."),
  line2: z.preprocess(blankToUndefined, plainText(200).optional()),
  city: visibleText(2, 100, "Enter the city."),
  state: z.preprocess(blankToUndefined, plainText(100).optional()),
  postalCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9 -]{1,18}[A-Za-z0-9]$/, "Enter a valid postal code."),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Use a 2-letter country code."),
  /** India: the state/UT code from the checkout list. */
  stateCode: z.preprocess(blankToUndefined, z.string().trim().toUpperCase().max(10).optional()),
});

const placeOrderFields = z.object({
  storeId: z.uuid("Store not found."),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Idempotency key must be 8 to 128 characters.")
    .max(128, "Idempotency key must be 8 to 128 characters.")
    .regex(/^[A-Za-z0-9._:-]+$/, "Use letters, numbers and . _ : - only."),
  lines: cartLinesSchema,
  customer: customerInput,
  /** Left out only when the buyer collects the order from the store. */
  shippingAddress: addressInput.optional(),
  paymentMethod: z.enum(["cod", "online"], { error: "Choose a payment method." }),
  /** Optional: the total the buyer saw. A different server total refuses the order instead of charging more. */
  expectedTotalMinor: z.number().int().min(0).max(MAX_MINOR).optional(),
  /** Optional coupon code. A code that cannot be applied refuses the order (the buyer is never charged more silently). */
  couponCode: z.preprocess(blankToUndefined, z.string().trim().max(64).optional()),
  /** The delivery method the buyer chose (rate id, "flat" or "pickup"). Omitted = the cheapest valid method. */
  shippingOptionId: z.preprocess(blankToUndefined, z.string().trim().max(40).optional()),
});
const placeOrderInput = placeOrderFields.superRefine((o, c) => {
  if (!o.shippingAddress && o.shippingOptionId !== PICKUP_OPTION_ID) c.addIssue({ code: "custom", path: ["shippingAddress", "line1"], message: "Enter the street address." });
});
export type PlaceOrderInput = z.input<typeof placeOrderInput>;
export type ManualOrderInput = Omit<PlaceOrderInput, "storeId" | "paymentMethod" | "expectedTotalMinor">;

/** Who is creating the order: a shopper on the storefront, or staff entering a phone / WhatsApp order. */
type Origin = { kind: "storefront" } | { kind: "manual"; ctx: TenantContext };

/** Staff-entered orders work for any native store of the tenant that has a currency (it need not be published). */
async function loadManualStore(db: Db, ctx: TenantContext, storeId: string): Promise<StoreForOrders> {
  const store = await merchantNativeStore(db, ctx, storeId);
  if (!store.currency) throw new DomainError("unavailable", "Set the store currency before creating orders.");
  if (store.status === "archived") throw new DomainError("unavailable", "This store is archived.");
  return { id: store.id, tenantId: store.tenantId, currency: store.currency, country: store.country, name: store.name, slug: store.slug, timezone: store.timezone };
}

export interface SellableVariant {
  variantId: string;
  label: string;
  unitPriceMinor: number;
}

/** Items staff can put on a manual order: active products, non-archived variants. Bounded; prices are for display, priceCart decides. */
export async function listSellableVariants(db: Db, ctx: TenantContext, storeId: string, limit = 300): Promise<SellableVariant[]> {
  authorize(ctx, "orders.create");
  await merchantNativeStore(db, ctx, storeId);
  const rows = await db
    .select({ variantId: variants.id, productName: products.name, title: variants.title, sku: variants.sku, base: products.basePriceMinor, override: variants.priceOverrideMinor })
    .from(variants)
    .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
    .where(and(eq(variants.tenantId, ctx.tenantId), eq(variants.storeId, storeId), isNull(variants.archivedAt), eq(products.status, "active")))
    .orderBy(asc(products.name), asc(variants.title))
    .limit(Math.min(Math.max(limit, 1), 300));
  return rows.map((r) => ({
    variantId: r.variantId,
    label: `${r.productName}${r.title && r.title.toLowerCase() !== "default" ? ` (${r.title})` : ""} · ${r.sku}`,
    unitPriceMinor: r.override ?? r.base,
  }));
}

/* ----------------------------------------------------------- place order */

export interface PlacedOrder {
  order: Order;
  items: OrderItem[];
  payment: Payment;
  /** True when this call returned an order created by an earlier call with the same idempotency key. */
  replayed: boolean;
  /**
   * The buyer's order link token. Shown ONCE (only its hash is stored). A replay of the same request
   * issues a fresh token and retires the previous one, because the earlier response may have been lost.
   */
  accessToken: string;
}

/** 24 random bytes = 192 bits, 32 URL-safe characters. */
const ACCESS_TOKEN_BYTES = 24;
const newAccessToken = () => randomToken(ACCESS_TOKEN_BYTES);
export { hashAccessToken };

async function loadPlaced(db: Db, order: Order, replayed: boolean, accessToken: string): Promise<PlacedOrder> {
  const items = await db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.tenantId, order.tenantId), eq(orderItems.storeId, order.storeId), eq(orderItems.orderId, order.id)))
    .orderBy(asc(orderItems.createdAt), asc(orderItems.id));
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.tenantId, order.tenantId), eq(payments.storeId, order.storeId), eq(payments.orderId, order.id)))
    .orderBy(asc(payments.createdAt))
    .limit(1);
  return { order, items, payment: payment!, replayed, accessToken };
}

async function findByIdempotencyKey(db: Db, storeId: string, key: string, requestHash: string): Promise<PlacedOrder | null> {
  const [existing] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.storeId, storeId), eq(orders.idempotencyKey, key)))
    .limit(1);
  if (!existing) return null;
  // A reused key with a different request must not return (or leak) someone else's order.
  if (existing.requestHash !== requestHash) {
    throw new DomainError("conflict", "This idempotency key was already used for a different order. Start a new checkout.");
  }
  // The raw token was never stored, so a replay cannot return it. It must NOT rotate the token either: a double
  // submit would kill the link the first response already holds. The empty token tells the client to use the
  // order-number lookup instead (limited view, no name or address).
  return loadPlaced(db, existing, true, "");
}

export async function upsertCustomer(
  t: Db,
  scope: { tenantId: string; storeId: string },
  c: { name: string; email?: string; phone?: string; marketingConsent: boolean },
  now: Date,
): Promise<StoreCustomer> {
  const find = async (): Promise<StoreCustomer | undefined> => {
    if (c.email) {
      const [byEmail] = await t
        .select()
        .from(storeCustomers)
        .where(and(eq(storeCustomers.tenantId, scope.tenantId), eq(storeCustomers.storeId, scope.storeId), eq(storeCustomers.email, c.email)))
        .limit(1);
      if (byEmail) return byEmail;
    }
    if (c.phone) {
      const [byPhone] = await t
        .select()
        .from(storeCustomers)
        .where(and(eq(storeCustomers.tenantId, scope.tenantId), eq(storeCustomers.storeId, scope.storeId), eq(storeCustomers.phone, c.phone)))
        .limit(1);
      return byPhone;
    }
    return undefined;
  };
  let customer = await find();
  if (!customer) {
    const [created] = await t
      .insert(storeCustomers)
      .values({
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        email: c.email ?? null,
        phone: c.phone ?? null,
        name: c.name,
        marketingConsent: c.marketingConsent,
        consentAt: c.marketingConsent ? now : null,
      })
      .onConflictDoNothing()
      .returning();
    customer = created ?? (await find());
    if (created) return created;
  }
  if (!customer) throw new DomainError("conflict", "Could not save your details. Please try again.");
  // Consent is only recorded when the customer record is first created. A later checkout that happens to
  // use the same email or phone cannot switch it on: the buyer is not verified, so it could be someone else.
  return customer;
}

/**
 * Places an order for a native store. Idempotent per (store, idempotencyKey): a retry returns the same
 * order and changes nothing. The cart is re-priced inside the transaction from the catalogue; stock is
 * decremented atomically (reason "sold") so the last unit is sold once; everything commits together or
 * not at all. Rate limiting belongs to the calling route.
 */
export async function placeOrder(db: Db, input: PlaceOrderInput): Promise<PlacedOrder> {
  return placeOrderFrom(db, input, { kind: "storefront" });
}

/**
 * Staff-entered order (phone, WhatsApp, walk-in). Same pricing (priceCart), same stock rules, same
 * idempotency as the storefront. Payment is always "pay on delivery / collect later": staff mark the
 * money as received on the order when it arrives.
 */
export async function createManualOrder(db: Db, ctx: TenantContext, storeId: string, input: ManualOrderInput): Promise<PlacedOrder> {
  authorize(ctx, "orders.create");
  await merchantNativeStore(db, ctx, storeId);
  return placeOrderFrom(db, { ...input, storeId, paymentMethod: "cod" }, { kind: "manual", ctx });
}

async function placeOrderFrom(db: Db, input: PlaceOrderInput, origin: Origin): Promise<PlacedOrder> {
  const data = parse(placeOrderInput, input);
  const resolveStore = (d: Db) => (origin.kind === "manual" ? loadManualStore(d, origin.ctx, data.storeId) : loadOrderableStore(d, data.storeId));
  const actor = origin.kind === "manual" ? ({ type: "user", id: origin.ctx.userId } as const) : ({ type: "buyer" } as const);
  // India: a state typed as its code ("MH") counts as the chosen state.
  const to = data.shippingAddress;
  const pickup = data.shippingOptionId === PICKUP_OPTION_ID;
  const country = to?.country;
  const typedState = (to?.state ?? "").trim().toUpperCase();
  const stateCode = country === "IN" ? (to?.stateCode ?? (isIndiaStateCode(typedState) ? typedState : undefined)) : undefined;
  if (stateCode !== undefined && !isIndiaStateCode(stateCode)) {
    throw new DomainError("validation", "Please correct the highlighted fields.", { "shippingAddress.state": "Choose your state from the list." });
  }
  const lines = mergeCartLines(data.lines);
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify({
        l: [...lines].sort((a, b) => (a.variantId < b.variantId ? -1 : 1)),
        c: [data.customer.name, data.customer.email ?? null, data.customer.phone ?? null],
        a: to ?? null,
        m: data.paymentMethod,
        ...(data.couponCode ? { k: data.couponCode.toUpperCase() } : {}),
        ...(data.shippingOptionId ? { s: data.shippingOptionId } : {}),
      }),
    )
    .digest("hex");

  const replay = await findByIdempotencyKey(db, data.storeId, data.idempotencyKey, requestHash);
  if (replay) return replay;
  await resolveStore(db); // fail fast with a clear reason (draft, paused, closed)
  const accessToken = newAccessToken();

  try {
    return await db.transaction(async (tx) => {
      const t = asDb(tx);
      const now = new Date();
      const store = await resolveStore(t);
      const scope = { tenantId: store.tenantId, storeId: store.id };
      const settings = await ensureCommerceSettings(t, store.tenantId, store.id);

      const available = origin.kind === "manual" ? { cod: true, online: false } : methodsAvailable(settings);
      if (data.paymentMethod === "cod" && !available.cod) {
        throw new DomainError("validation", "Cash on delivery is not offered by this store.", { paymentMethod: "Choose another payment method." });
      }
      if (data.paymentMethod === "online" && !available.online) {
        throw new DomainError("unavailable", "Online payment is not available for this store.", { paymentMethod: "Choose another payment method." });
      }

      if (!pickup && settings.taxMode === "gst_india" && country === "IN" && !stateCode) {
        throw new DomainError("validation", "Please correct the highlighted fields.", { "shippingAddress.state": "Choose your state from the list." });
      }
      const quoteOpts = {
        couponCode: data.couponCode,
        destination: to ? { country: to.country, stateCode, postalCode: to.postalCode } : undefined,
        shippingOptionId: data.shippingOptionId,
        paymentMethod: data.paymentMethod,
        contact: { email: data.customer.email ?? null, phone: data.customer.phone ?? null },
        now,
      };
      const quote = await priceCart(t, store, settings, lines, quoteOpts);
      if (!quote.orderable) throw new CartNotOrderableError(quote);
      if (data.couponCode && !quote.coupon) {
        const message = quote.couponError ?? "This code is not valid.";
        throw new DomainError("validation", message, { couponCode: message });
      }
      if (pickup && quote.shipping.selectedId !== PICKUP_OPTION_ID) {
        throw new CartNotOrderableError(quote, "Store pickup is no longer offered. Enter an address or choose a delivery method.");
      }
      if (quote.shipping.status !== "ok") {
        const message = "We do not deliver to this address yet.";
        throw new DomainError("validation", message, { "shippingAddress.postalCode": message });
      }
      if (data.shippingOptionId && quote.shipping.selectedId !== data.shippingOptionId) {
        throw new CartNotOrderableError(quote, "That delivery method is not available for this address. Choose a delivery method and try again.");
      }
      const chosen = quote.shipping.options.find((o) => o.id === quote.shipping.selectedId)!;
      const shippingMethod: OrderShippingMethod = { id: chosen.id, kind: chosen.kind, name: chosen.name, etaText: chosen.etaText };
      if (data.expectedTotalMinor !== undefined && data.expectedTotalMinor !== quote.totalMinor) {
        throw new CartNotOrderableError(quote, "The price changed since you last saw it. Review the new total and try again.");
      }
      if (data.paymentMethod === "online" && quote.totalMinor === 0) {
        throw new DomainError("validation", "An order with nothing to pay cannot use online payment.", { paymentMethod: "Choose cash on delivery." });
      }

      // Stock first, in a fixed variant order (consistent lock order). The single conditional UPDATE per
      // line is what stops two buyers taking the last unit.
      for (const l of [...quote.lines].sort((a, b) => (a.variantId < b.variantId ? -1 : 1))) {
        if (!l.trackStock) continue;
        try {
          await applyStockDelta(t, {
            ...scope,
            variantId: l.variantId,
            delta: -l.quantity,
            reason: "sold",
            note: "Checkout",
            actorType: "system",
          });
        } catch (e) {
          if (e instanceof DomainError && e.code === "conflict") throw new CartNotOrderableError(await priceCart(t, store, settings, lines, quoteOpts));
          throw e;
        }
      }

      const customer = await upsertCustomer(t, scope, data.customer, now);

      // Sequential per-store number: the UPDATE row-locks the settings row, so numbers are unique and,
      // because it runs after the stock steps and rolls back with them, gapless on failure.
      const [counter] = await t
        .update(storeCommerceSettings)
        .set({ nextOrderNumber: sql`${storeCommerceSettings.nextOrderNumber} + 1` })
        .where(and(eq(storeCommerceSettings.tenantId, store.tenantId), eq(storeCommerceSettings.storeId, store.id)))
        .returning({ next: storeCommerceSettings.nextOrderNumber });
      const orderNumber = counter!.next - 1;

      const providerId = data.paymentMethod === "cod" ? "cod" : onlinePaymentProviderId()!;
      const expectedPaymentStatus = data.paymentMethod === "cod" ? "pay_on_delivery" : "awaiting_payment";
      const address: ShippingAddress = to
        ? {
            line1: to.line1,
            ...(to.line2 && { line2: to.line2 }),
            city: to.city,
            ...(stateCode ? { state: indiaStateName(stateCode) ?? stateCode, stateCode } : to.state ? { state: to.state } : {}),
            postalCode: to.postalCode,
            country: to.country,
          }
        : { line1: PICKUP_ADDRESS_LINE, city: "In store", postalCode: "-", country: store.country ?? "IN" };
      const [order] = await t
        .insert(orders)
        .values({
          ...scope,
          orderNumber,
          status: "placed",
          paymentStatus: expectedPaymentStatus,
          paymentMethod: data.paymentMethod,
          currency: quote.currency,
          subtotalMinor: quote.subtotalMinor,
          shippingMinor: quote.shippingMinor,
          taxMinor: quote.taxMinor,
          totalMinor: quote.totalMinor,
          taxRateBp: quote.taxRateBp,
          taxInclusive: quote.taxInclusive,
          discountMinor: quote.discountMinor,
          discountCode: quote.coupon?.code ?? null,
          codFeeMinor: quote.codFeeMinor,
          shippingMethod,
          source: origin.kind === "manual" ? "manual" : "storefront",
          createdByUserId: origin.kind === "manual" ? origin.ctx.userId : null,
          customerId: customer.id,
          contactName: data.customer.name,
          contactEmail: data.customer.email ?? null,
          contactPhone: data.customer.phone ?? null,
          shippingAddress: address,
          idempotencyKey: data.idempotencyKey,
          requestHash,
          accessTokenHash: hashAccessToken(accessToken),
          placedAt: now,
        })
        .returning();
      const items = await t
        .insert(orderItems)
        .values(
          quote.lines.map((l) => ({
            ...scope,
            orderId: order!.id,
            productId: l.productId!,
            variantId: l.variantId,
            productName: l.productName!,
            variantSku: l.variantSku!,
            variantTitle: l.variantTitle!,
            optionValues: l.optionValues,
            unitPriceMinor: l.unitPriceMinor!,
            quantity: l.quantity,
            lineTotalMinor: l.lineTotalMinor!,
            stockDecremented: l.trackStock,
            discountMinor: l.discountMinor,
            taxMinor: l.taxMinor,
            taxRateBp: l.taxRateBp,
            hsnCode: l.hsnCode,
          })),
        )
        .returning();
      // Tax is frozen onto the order here; later changes to tax settings never touch these rows.
      if (quote.taxComponents.length > 0) {
        const itemByVariant = new Map(items.map((i) => [i.variantId, i.id]));
        await t.insert(orderTaxLines).values(
          quote.taxComponents.map((c) => ({
            ...scope,
            orderId: order!.id,
            orderItemId: c.variantId ? itemByVariant.get(c.variantId)! : null,
            label: c.label,
            ratePpm: c.ratePpm,
            baseMinor: c.baseMinor,
            amountMinor: c.amountMinor,
          })),
        );
      }
      // Coupon use is counted here, atomically with the order (see redeemDiscountInTx).
      if (quote.coupon && quote.couponId) {
        await redeemDiscountInTx(t, scope, {
          discountId: quote.couponId,
          orderId: order!.id,
          amountMinor: quote.discountMinor,
          contactEmail: data.customer.email ?? null,
          contactPhone: data.customer.phone ?? null,
          now,
          currency: quote.currency,
        });
      }

      const provider = getPaymentProvider(providerId);
      const created = await provider.createPayment({
        ...scope,
        orderId: order!.id,
        orderNumber,
        amountMinor: quote.totalMinor,
        currency: quote.currency,
        idempotencyKey: `order:${order!.id}`,
      });
      if (created.status !== expectedPaymentStatus) throw new DomainError("unavailable", "The payment provider returned an unexpected state.");
      const [payment] = await t
        .insert(payments)
        .values({
          ...scope,
          orderId: order!.id,
          provider: providerId,
          method: data.paymentMethod,
          status: created.status,
          amountMinor: quote.totalMinor,
          currency: quote.currency,
          providerReference: created.providerReference,
          idempotencyKey: `order:${order!.id}`,
        })
        .returning();

      await appendOrderEvent(t, { ...scope, orderId: order!.id }, { type: "placed", toStatus: "placed", paymentTo: created.status, actor, note: origin.kind === "manual" ? "Entered by a team member." : null });
      await auditOrder(t, scope, origin.kind === "manual" ? actor : { type: "system" }, origin.kind === "manual" ? "order.created_manually" : "order.placed", order!.id, {
        orderNumber,
        totalMinor: quote.totalMinor,
        currency: quote.currency,
        paymentMethod: data.paymentMethod,
        lines: quote.lines.length,
        discountMinor: quote.discountMinor,
        discountCode: quote.coupon?.code ?? null,
        shippingMethod: shippingMethod.kind,
      });
      // Queued in the same transaction: no order, no email. The link is removed from the outbox once sent.
      if (data.customer.email && store.slug) {
        await enqueueEmail(
          t,
          {
            tenantId: store.tenantId,
            idempotencyKey: `order-placed:${order!.id}`,
            templateId: "order_placed",
            to: data.customer.email,
            variables: {
              storeName: oneLine(store.name ?? "", "The store"),
              recipientName: oneLine(data.customer.name),
              orderNumber: String(orderNumber),
              totalText: formatMinor(quote.totalMinor, quote.currency),
              paymentText: data.paymentMethod === "cod" ? (pickup ? "Pay at the store when you collect. Nothing has been charged." : "Pay on delivery. Nothing has been charged.") : "Online. The order is not paid until the payment is confirmed.",
              orderUrl: `${appBaseUrl()}/s/${store.slug}/order/${accessToken}`,
            },
          },
          now,
        );
      }
      await bumpCounter(t, { ...scope, metric: "orders_placed", delta: 1, now });
      await emitOrderEvent(t, order!, "order_created", now);
      return { order: order!, items, payment: payment!, replayed: false, accessToken };
    });
  } catch (e) {
    // A concurrent request with the same key may have won (unique violation) or finished while we waited
    // on stock locks: return its order rather than an error.
    const winner = await findByIdempotencyKey(db, data.storeId, data.idempotencyKey, requestHash);
    if (winner) return winner;
    if (isUniqueViolation(e, "orders_store_idempotency_key")) throw new DomainError("conflict", "Your order is still being placed. Please try again.");
    throw e;
  }
}

/* ----------------------------------------------------- merchant: reading */

const listFilters = z.object({
  status: z.enum(["placed", "confirmed", "packed", "shipped", "delivered", "cancelled", "all"]).default("all"),
  q: plainText(100).optional(),
  tag: z.preprocess(blankToUndefined, z.string().trim().toLowerCase().max(24).optional()),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).max(100_000).default(0),
});
export type OrderListFilters = z.input<typeof listFilters>;
export interface OrderListRow extends Order {
  itemCount: number;
}

/** Newest first. Page size is bounded (max 100). `q` matches an order number, customer email or name. */
export async function listOrders(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  filters: OrderListFilters = {},
): Promise<{ rows: OrderListRow[]; total: number; limit: number; offset: number }> {
  authorize(ctx, "orders.read");
  await merchantNativeStore(db, ctx, storeId);
  const f = parse(listFilters, filters);
  const q = f.q?.replace(/^#/, "");
  const pattern = q ? `%${escapeLike(q)}%` : null;
  const numeric = q && /^\d{1,9}$/.test(q) ? Number(q) : null;
  const where = and(
    eq(orders.tenantId, ctx.tenantId),
    eq(orders.storeId, storeId),
    f.status === "all" ? undefined : eq(orders.status, f.status),
    f.tag ? sql`${orders.tags} @> ${JSON.stringify([f.tag])}::jsonb` : undefined,
    pattern
      ? or(numeric !== null ? eq(orders.orderNumber, numeric) : undefined, ilike(orders.contactEmail, pattern), ilike(orders.contactName, pattern))
      : undefined,
  );
  const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)::int` }).from(orders).where(where);
  const rows = await db
    .select()
    .from(orders)
    .where(where)
    .orderBy(desc(orders.placedAt), desc(orders.orderNumber))
    .limit(f.limit)
    .offset(f.offset);
  const counts = rows.length
    ? await db
        .select({ orderId: orderItems.orderId, n: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int` })
        .from(orderItems)
        .where(and(eq(orderItems.tenantId, ctx.tenantId), eq(orderItems.storeId, storeId), inArray(orderItems.orderId, rows.map((r) => r.id))))
        .groupBy(orderItems.orderId)
    : [];
  const byOrder = new Map(counts.map((c) => [c.orderId, Number(c.n)]));
  return { total, limit: f.limit, offset: f.offset, rows: rows.map((r) => ({ ...r, itemCount: byOrder.get(r.id) ?? 0 })) };
}

async function loadOrder(db: Db, tenantId: string, storeId: string, orderId: string): Promise<Order> {
  assertUuid(orderId, "Order");
  const [o] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.storeId, storeId), eq(orders.id, orderId)))
    .limit(1);
  if (!o) throw new DomainError("not_found", "Order not found.");
  return o;
}

export interface OrderDetail {
  order: Order;
  items: OrderItem[];
  payments: Payment[];
  events: OrderEvent[];
  taxLines: OrderTaxLine[];
  refunds: Refund[];
  returns: ReturnWithItems[];
  notes: OrderNote[];
}

export async function getOrder(db: Db, ctx: TenantContext, storeId: string, orderId: string): Promise<OrderDetail> {
  authorize(ctx, "orders.read");
  await merchantNativeStore(db, ctx, storeId);
  const order = await loadOrder(db, ctx.tenantId, storeId, orderId);
  const [items, pays, evs] = await Promise.all([
    db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.tenantId, ctx.tenantId), eq(orderItems.storeId, storeId), eq(orderItems.orderId, order.id)))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id)),
    db
      .select()
      .from(payments)
      .where(and(eq(payments.tenantId, ctx.tenantId), eq(payments.storeId, storeId), eq(payments.orderId, order.id)))
      .orderBy(asc(payments.createdAt)),
    db
      .select()
      .from(orderEvents)
      .where(and(eq(orderEvents.tenantId, ctx.tenantId), eq(orderEvents.storeId, storeId), eq(orderEvents.orderId, order.id)))
      .orderBy(asc(orderEvents.createdAt), asc(orderEvents.id))
      .limit(200),
  ]);
  const scope = { tenantId: ctx.tenantId, storeId, orderId: order.id };
  const [taxLines, refundRows, returns, notes] = await Promise.all([loadTaxLines(db, scope), listRefundsForOrder(db, scope), listReturnsForOrder(db, scope), listOrderNotes(db, scope)]);
  return { order, items, payments: pays, events: evs, taxLines, refunds: refundRows, returns, notes };
}

async function loadTaxLines(db: Db, scope: { tenantId: string; storeId: string; orderId: string }): Promise<OrderTaxLine[]> {
  return db
    .select()
    .from(orderTaxLines)
    .where(and(eq(orderTaxLines.tenantId, scope.tenantId), eq(orderTaxLines.storeId, scope.storeId), eq(orderTaxLines.orderId, scope.orderId)))
    .orderBy(asc(orderTaxLines.createdAt), asc(orderTaxLines.id))
    .limit(200);
}

/** Tax of an order for display: its frozen tax lines, or (orders from before tax lines existed) the single stored rate. */
export function orderTaxSummary(order: Pick<Order, "taxMinor" | "taxRateBp">, lines: Pick<OrderTaxLine, "label" | "ratePpm" | "baseMinor" | "amountMinor">[]): { label: string; ratePpm: number; amountMinor: number }[] {
  if (lines.length > 0) return summarizeTax(lines);
  return order.taxMinor > 0 ? [{ label: "Tax", ratePpm: order.taxRateBp * 100, amountMinor: order.taxMinor }] : [];
}

/* ------------------------------------------------------ merchant: changes */

const STAMP = {
  confirmed: "confirmedAt",
  packed: "packedAt",
  shipped: "shippedAt",
  delivered: "deliveredAt",
} as const;

/**
 * Moves an order one step forward (confirmed, packed, shipped, delivered). Skipping steps or leaving a
 * terminal state is rejected; "cancelled" is routed to cancelOrder. An online order cannot be worked on
 * until its payment is verified as paid.
 */
const trackingInput = z
  .object({
    carrier: z.preprocess(blankToUndefined, plainText(80).optional()),
    trackingNumber: z.preprocess(blankToUndefined, plainText(80).optional()),
    trackingUrl: z.preprocess(
      blankToUndefined,
      z
        .string()
        .trim()
        .max(500, "The link is too long.")
        .refine((v) => {
          try {
            const u = new URL(v);
            return u.protocol === "https:" && !u.username && !u.password;
          } catch {
            return false;
          }
        }, "Enter a full https:// link.")
        .optional(),
    ),
  })
  .default({});
export type TrackingInput = z.input<typeof trackingInput>;

/**
 * Invoice numbering (decision D-I1): one gap-free sequence per store, issued when the order is marked
 * SHIPPED (the moment the goods leave; an order can no longer be cancelled after that, so an issued number
 * is never voided). The UPDATE row-locks the settings row and runs in the same transaction as the status
 * change, so concurrent shipments get different numbers and a failed shipment leaves no gap. The seller
 * details are copied onto the order at that moment, so later edits never rewrite an issued invoice.
 */
export async function issueInvoiceInTx(t: Db, scope: { tenantId: string; storeId: string }, now: Date): Promise<{ invoiceNumber: number; invoicedAt: Date; invoiceSeller: InvoiceSeller }> {
  await ensureCommerceSettings(t, scope.tenantId, scope.storeId);
  const [s] = await t
    .update(storeCommerceSettings)
    .set({ nextInvoiceNumber: sql`${storeCommerceSettings.nextInvoiceNumber} + 1` })
    .where(and(eq(storeCommerceSettings.tenantId, scope.tenantId), eq(storeCommerceSettings.storeId, scope.storeId)))
    .returning();
  return {
    invoiceNumber: s!.nextInvoiceNumber - 1,
    invoicedAt: now,
    invoiceSeller: { legalName: s!.sellerLegalName, address: s!.sellerAddress, taxId: s!.sellerTaxId, taxIdLabel: s!.sellerTaxIdLabel },
  };
}

/** Corrects the carrier / tracking details of an order that has already shipped. */
export async function updateTracking(db: Db, ctx: TenantContext, storeId: string, orderId: string, tracking: TrackingInput): Promise<Order> {
  authorize(ctx, "orders.write");
  await merchantNativeStore(db, ctx, storeId);
  const tr = parse(trackingInput, tracking);
  const order = await loadOrder(db, ctx.tenantId, storeId, orderId);
  if (order.status !== "shipped" && order.status !== "delivered") throw new DomainError("conflict", "Tracking can be added once the order has shipped.");
  const [row] = await db
    .update(orders)
    .set({ carrier: tr.carrier ?? null, trackingNumber: tr.trackingNumber ?? null, trackingUrl: tr.trackingUrl ?? null, updatedAt: new Date() })
    .where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.id, order.id)))
    .returning();
  const scope = { tenantId: ctx.tenantId, storeId, orderId: order.id };
  await appendOrderEvent(db, scope, { type: "tracking_updated", actor: { type: "user", id: ctx.userId } });
  await auditOrder(db, scope, { type: "user", id: ctx.userId }, "order.tracking_updated", order.id, { orderNumber: order.orderNumber, hasNumber: Boolean(tr.trackingNumber), hasUrl: Boolean(tr.trackingUrl) });
  return row!;
}

export async function advanceOrderStatus(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  orderId: string,
  to: OrderStatus,
  tracking?: TrackingInput,
): Promise<Order> {
  authorize(ctx, "orders.write");
  await merchantNativeStore(db, ctx, storeId);
  const target = parse(z.enum(["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"]), to);
  if (target === "cancelled") return cancelOrder(db, ctx, storeId, orderId);
  const tr = parse(trackingInput, target === "shipped" ? tracking : undefined);
  const order = await loadOrder(db, ctx.tenantId, storeId, orderId);
  assertTransition(orderTransitions, order.status, target, "Order");
  // A refund recorded after shipping must not strand the order: only unpaid/failed/cancelled payments block work.
  if (order.paymentMethod === "online" && order.paymentStatus !== "paid" && order.paymentStatus !== "refunded") {
    throw new DomainError("conflict", "This order has not been paid online yet. It can be confirmed once the payment is verified.");
  }
  const stamp = STAMP[target as keyof typeof STAMP];
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const scopeStore = { tenantId: ctx.tenantId, storeId };
    const shipFields =
      target === "shipped"
        ? { carrier: tr.carrier ?? null, trackingNumber: tr.trackingNumber ?? null, trackingUrl: tr.trackingUrl ?? null, ...(order.invoiceNumber === null ? await issueInvoiceInTx(t, scopeStore, now) : {}) }
        : {};
    const [row] = await t
      .update(orders)
      .set({ status: target, [stamp]: now, updatedAt: now, ...shipFields })
      .where(
        and(
          eq(orders.tenantId, ctx.tenantId),
          eq(orders.storeId, storeId),
          eq(orders.id, order.id),
          eq(orders.status, order.status),
          // The payment state we checked above must still hold when the update lands.
          eq(orders.paymentStatus, order.paymentStatus),
        ),
      )
      .returning();
    if (!row) throw new DomainError("conflict", "This order changed while you were updating it. Refresh and try again.");
    const scope = { tenantId: ctx.tenantId, storeId, orderId: order.id };
    await appendOrderEvent(t, scope, { type: "status_changed", fromStatus: order.status, toStatus: target, actor: { type: "user", id: ctx.userId } });
    await auditOrder(t, scope, { type: "user", id: ctx.userId }, "order.status_changed", order.id, {
      orderNumber: order.orderNumber,
      from: order.status,
      to: target,
    });
    if (target === "shipped" && row.invoiceNumber !== null && order.invoiceNumber === null) {
      await appendOrderEvent(t, scope, { type: "invoice_issued", actor: { type: "system" }, note: `Invoice ${row.invoiceNumber} issued.` });
      await auditOrder(t, scope, { type: "system" }, "order.invoice_issued", order.id, { orderNumber: order.orderNumber, invoiceNumber: row.invoiceNumber });
    }
    if (target === "delivered") await emitOrderEvent(t, row, "order_completed", now);
    if (row.contactEmail && (target === "shipped" || target === "delivered")) {
      const store = await storeMailInfo(t, ctx.tenantId, storeId);
      const common = { storeName: oneLine(store.name, "The store"), recipientName: oneLine(row.contactName), orderNumber: String(row.orderNumber) };
      const how = isPickup(row) ? { pickup: "yes" as const } : {};
      if (target === "shipped") {
        const carrierText = isPickup(row) ? oneLine(row.shippingMethod?.etaText ?? "", "Collect it from the store.", 200) : [row.carrier ? `Carrier: ${row.carrier}.` : null, row.trackingNumber ? `Tracking number: ${row.trackingNumber}.` : null].filter(Boolean).join(" ") || "The store did not add tracking details.";
        await enqueueEmail(t, { tenantId: ctx.tenantId, idempotencyKey: `order-shipped:${row.id}`, templateId: "order_shipped", to: row.contactEmail, variables: { ...common, ...how, carrierText: oneLine(carrierText, "Shipped.", 200), ...(row.trackingUrl ? { trackingUrl: row.trackingUrl } : {}) } }, now);
      } else {
        const [st] = await t.select({ days: storeCommerceSettings.returnWindowDays }).from(storeCommerceSettings).where(and(eq(storeCommerceSettings.tenantId, ctx.tenantId), eq(storeCommerceSettings.storeId, storeId))).limit(1);
        const returnsText = st?.days ? `You can request a return from your private order page within ${st.days} days.` : "If something is wrong with your order, contact the store.";
        await enqueueEmail(t, { tenantId: ctx.tenantId, idempotencyKey: `order-delivered:${row.id}`, templateId: "order_delivered", to: row.contactEmail, variables: { ...common, ...how, returnsText } }, now);
      }
    }
    return row;
  });
}

const cancelInput = z.object({ reason: plainText(300).optional() }).default({});

/**
 * Cancels an order from placed/confirmed/packed and returns every stocked line to the shelf exactly
 * once (ledger reason "returned"). Repeating the call on a cancelled order changes nothing.
 */
export async function cancelOrder(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  orderId: string,
  opts: { reason?: string } = {},
): Promise<Order> {
  authorize(ctx, "orders.write");
  await merchantNativeStore(db, ctx, storeId);
  const { reason } = parse(cancelInput, opts);
  const order = await loadOrder(db, ctx.tenantId, storeId, orderId);
  if (order.status === "cancelled") return order;
  assertTransition(orderTransitions, order.status, "cancelled", "Order");
  return db.transaction(async (tx) => {
    const cancelled = await cancelOrderInTx(
      asDb(tx),
      { tenantId: ctx.tenantId, storeId, orderId: order.id },
      { type: "user", id: ctx.userId },
      reason || null,
      new Date(),
    );
    if (cancelled) return cancelled;
    // Lost a race: someone else changed it first. Cancelled is the idempotent success; anything else is a conflict.
    const current = await loadOrder(asDb(tx), ctx.tenantId, storeId, order.id);
    if (current.status === "cancelled") return current;
    throw new DomainError("invalid_transition", `Order cannot move from "${current.status}" to "cancelled".`);
  });
}

/** Cash on delivery: records that the cash was collected. Only after the order has shipped. */
export async function markCashCollected(db: Db, ctx: TenantContext, storeId: string, orderId: string): Promise<Order> {
  authorize(ctx, "orders.write");
  await merchantNativeStore(db, ctx, storeId);
  const order = await loadOrder(db, ctx.tenantId, storeId, orderId);
  if (order.paymentMethod !== "cod") throw new DomainError("validation", "Only cash-on-delivery orders can be marked as cash collected.");
  if (order.paymentStatus === "paid") return order;
  assertTransition(paymentTransitions, order.paymentStatus, "paid", "Payment");
  // A storefront COD order is paid at the door. A staff-entered order can be paid any time (counter, transfer).
  if (order.source !== "manual" && order.status !== "shipped" && order.status !== "delivered") {
    throw new DomainError("conflict", "Cash can be marked as collected once the order has shipped.");
  }
  if (order.status === "cancelled") throw new DomainError("conflict", "This order is cancelled.");
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const [row] = await t
      .update(orders)
      .set({ paymentStatus: "paid", updatedAt: now })
      .where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.id, order.id), eq(orders.paymentStatus, "pay_on_delivery")))
      .returning();
    if (!row) {
      const current = await loadOrder(t, ctx.tenantId, storeId, order.id);
      if (current.paymentStatus === "paid") return current;
      throw new DomainError("conflict", "This order changed while you were updating it. Refresh and try again.");
    }
    await t
      .update(payments)
      .set({ status: "paid", confirmedAt: now, updatedAt: now })
      .where(and(eq(payments.tenantId, ctx.tenantId), eq(payments.storeId, storeId), eq(payments.orderId, order.id), eq(payments.status, "pay_on_delivery")));
    const scope = { tenantId: ctx.tenantId, storeId, orderId: order.id };
    await appendOrderEvent(t, scope, { type: "payment_changed", paymentFrom: "pay_on_delivery", paymentTo: "paid", actor: { type: "user", id: ctx.userId } });
    await auditOrder(t, scope, { type: "user", id: ctx.userId }, "order.cash_collected", order.id, { orderNumber: order.orderNumber });
    await emitOrderEvent(t, row, "payment_completed", now);
    return row;
  });
}

/**
 * Records that everything still paid on an order was refunded. This only RECORDS it: no money is moved by
 * this system (no refund provider exists). The merchant refunds outside DigiTechzo and notes it here.
 */
export async function recordRefund(db: Db, ctx: TenantContext, storeId: string, orderId: string): Promise<Order> {
  authorize(ctx, "orders.refund");
  await merchantNativeStore(db, ctx, storeId);
  const order = await loadOrder(db, ctx.tenantId, storeId, orderId);
  if (order.paymentStatus === "refunded") return order;
  assertTransition(paymentTransitions, order.paymentStatus, "refunded", "Payment");
  const remaining = order.totalMinor - order.refundedMinor;
  if (remaining <= 0) throw new DomainError("conflict", "Nothing was paid for this order, so there is nothing to refund.");
  return db.transaction(async (tx) => {
    const r = await recordRefundInTx(asDb(tx), { tenantId: ctx.tenantId, storeId, orderId: order.id }, { type: "user", id: ctx.userId }, { amountMinor: remaining, idempotencyKey: `full:${order.id}:${order.refundedMinor}`, now: new Date() });
    return r.order;
  });
}

const partialRefundInput = z.object({
  amountMinor: z.number({ error: "Enter an amount." }).int("Use a whole number of minor units.").min(1, "Enter an amount above zero.").max(MAX_MINOR),
  note: z.preprocess(blankToUndefined, plainText(300).optional()),
  idempotencyKey: z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/),
});

/** Records a refund of part (or all) of what was paid. Never more than paid minus already refunded. Repeat-safe per idempotency key. */
export async function recordPartialRefund(db: Db, ctx: TenantContext, storeId: string, orderId: string, input: z.input<typeof partialRefundInput>): Promise<Order> {
  authorize(ctx, "orders.refund");
  await merchantNativeStore(db, ctx, storeId);
  const data = parse(partialRefundInput, input);
  const order = await loadOrder(db, ctx.tenantId, storeId, orderId);
  return db.transaction(async (tx) => {
    const r = await recordRefundInTx(asDb(tx), { tenantId: ctx.tenantId, storeId, orderId: order.id }, { type: "user", id: ctx.userId }, { amountMinor: data.amountMinor, idempotencyKey: `manual:${data.idempotencyKey}`, note: data.note ?? null, now: new Date() });
    return r.order;
  });
}

/* ---------------------------------------------------------------- buyer */

export interface BuyerOrderView {
  orderNumber: number;
  status: Order["status"];
  paymentStatus: Order["paymentStatus"];
  paymentMethod: Order["paymentMethod"];
  currency: string;
  subtotalMinor: number;
  shippingMinor: number;
  taxMinor: number;
  taxInclusive: boolean;
  totalMinor: number;
  contactName: string;
  shippingAddress: ShippingAddress;
  placedAt: Date;
  cancelledAt: Date | null;
  /** True when the order was cancelled because online payment did not arrive in time. */
  paymentExpired: boolean;
  /** Online order still waiting for payment: the moment it will be cancelled if nothing arrives. Null otherwise. */
  paymentDeadline: Date | null;
  /** Set when money arrived for an order that had already been cancelled; the store must refund or contact the buyer. */
  attention: "paid_after_cancel" | "paid_after_expiry" | null;
  items: { orderItemId: string; productName: string; variantTitle: string; optionValues: Record<string, string>; quantity: number; unitPriceMinor: number; lineTotalMinor: number }[];
  discountMinor: number;
  discountCode: string | null;
  codFeeMinor: number;
  shippingMethod: OrderShippingMethod | null;
  taxLines: { label: string; ratePpm: number; amountMinor: number }[];
  refundedMinor: number;
  /** Set once the store marked the order shipped and added them. */
  tracking: { carrier: string | null; number: string | null; url: string | null } | null;
  invoiceNumber: number | null;
  deliveredAt: Date | null;
  returns: { id: string; status: OrderReturn["status"]; resolution: string; reason: string; merchantNote: string | null; refundMinor: number; createdAt: Date; items: { productName: string; quantity: number }[] }[];
  returnPolicy: Pick<ReturnEligibility, "windowDays" | "canRequest" | "reason" | "items"> & { until: Date | null };
  timeline: { status: string | null; paymentStatus: string | null; at: Date }[];
}

export async function buildBuyerView(db: Db, o: Order): Promise<BuyerOrderView> {
  const [items, evs, settings] = await Promise.all([
    db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.tenantId, o.tenantId), eq(orderItems.storeId, o.storeId), eq(orderItems.orderId, o.id)))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id)),
    db
      .select()
      .from(orderEvents)
      .where(and(eq(orderEvents.tenantId, o.tenantId), eq(orderEvents.storeId, o.storeId), eq(orderEvents.orderId, o.id)))
      .orderBy(asc(orderEvents.createdAt), asc(orderEvents.id))
      .limit(100),
    o.paymentMethod === "online" && o.status === "placed" && o.paymentStatus === "awaiting_payment" ? readCommerceSettings(db, o.tenantId, o.storeId) : Promise.resolve(null),
  ]);
  const scope = { tenantId: o.tenantId, storeId: o.storeId, orderId: o.id };
  const [taxLines, returns, policy] = await Promise.all([loadTaxLines(db, scope), listReturnsForOrder(db, scope), returnEligibility(db, o, items)]);
  const attention = o.attentionReason === "paid_after_expiry" || o.attentionReason === "paid_after_cancel" ? o.attentionReason : null;
  return {
    orderNumber: o.orderNumber,
    status: o.status,
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod,
    currency: o.currency,
    subtotalMinor: o.subtotalMinor,
    shippingMinor: o.shippingMinor,
    taxMinor: o.taxMinor,
    taxInclusive: o.taxInclusive,
    totalMinor: o.totalMinor,
    contactName: o.contactName,
    shippingAddress: o.shippingAddress,
    placedAt: o.placedAt,
    cancelledAt: o.cancelledAt,
    paymentExpired: o.status === "cancelled" && o.cancelReason === PAYMENT_EXPIRED_REASON,
    paymentDeadline: settings ? new Date(o.placedAt.getTime() + effectiveExpiryMinutes(settings.unpaidOrderExpiryMinutes) * 60_000) : null,
    attention,
    discountMinor: o.discountMinor,
    discountCode: o.discountCode,
    codFeeMinor: o.codFeeMinor,
    shippingMethod: o.shippingMethod,
    taxLines: orderTaxSummary(o, taxLines),
    refundedMinor: o.refundedMinor,
    tracking: o.shippedAt && (o.carrier || o.trackingNumber || o.trackingUrl) ? { carrier: o.carrier, number: o.trackingNumber, url: o.trackingUrl } : null,
    invoiceNumber: o.invoiceNumber,
    deliveredAt: o.deliveredAt,
    returns: returns.map((r) => ({
      id: r.id,
      status: r.status,
      resolution: r.resolution,
      reason: r.reason,
      merchantNote: r.merchantNote,
      refundMinor: r.refundMinor,
      createdAt: r.createdAt,
      items: r.items.map((i) => ({ productName: i.productName, quantity: i.quantity })),
    })),
    returnPolicy: { windowDays: policy.windowDays, until: policy.until, canRequest: policy.canRequest, reason: policy.reason, items: policy.items },
    items: items.map((i) => ({
      orderItemId: i.id,
      productName: i.productName,
      variantTitle: i.variantTitle,
      optionValues: i.optionValues,
      quantity: i.quantity,
      unitPriceMinor: i.unitPriceMinor,
      lineTotalMinor: i.lineTotalMinor,
    })),
    // Merchant notes and actors stay private; the buyer sees what happened and when.
    timeline: evs
      .filter((e) => e.type === "placed" || e.type === "status_changed" || e.type === "payment_changed" || e.type === "cancelled")
      .map((e) => ({ status: e.toStatus, paymentStatus: e.paymentTo, at: e.createdAt })),
  };
}

/**
 * Primary buyer lookup: the unguessable token from the order link (see order-access.ts for the guarantees).
 */
export async function getOrderByAccessToken(db: Db, storeId: string, token: string): Promise<BuyerOrderView> {
  return buildBuyerView(db, await findOrderByAccessToken(db, storeId, token));
}

/** Order id for a valid token (same checks as above). Used by the development-only test payment. */
export async function orderIdForAccessToken(db: Db, storeId: string, token: string): Promise<string> {
  return (await findOrderByAccessToken(db, storeId, token)).id;
}

/**
 * FALLBACK lookup for a buyer who lost the link (and for orders placed before tokens existed): the order
 * number plus the email or phone used at checkout. The order number alone proves nothing. Any mismatch
 * (wrong number, wrong proof, other store, bad input) is the same not_found. The calling route must
 * rate-limit this strictly and MUST strip contactName and shippingAddress: this path is guessable, so it
 * is limited to status, totals and item names (see `toLimitedBuyerView`).
 */
export async function getOrderForBuyer(db: Db, storeId: string, orderNumber: number | string, proof: string): Promise<BuyerOrderView> {
  const notFound = lookupNotFound;
  const num = typeof orderNumber === "string" ? (/^#?\d{1,9}$/.test(orderNumber.trim()) ? Number(orderNumber.trim().replace("#", "")) : NaN) : orderNumber;
  if (!Number.isSafeInteger(num) || num < 1 || num > MAX_MINOR) throw notFound();
  const p = typeof proof === "string" ? proof.trim() : "";
  if (!p || p.length > 254) throw notFound();
  const store = await nativeStoreRow(db, storeId);
  if (!store) throw notFound();
  let proofCond;
  if (p.includes("@")) {
    const email = emailSchema.safeParse(p);
    if (!email.success) throw notFound();
    proofCond = eq(orders.contactEmail, email.data);
  } else {
    const phone = phoneSchema.safeParse(p);
    if (!phone.success) throw notFound();
    // The same number may be typed with or without the country code; other people's numbers never match.
    proofCond = inArray(orders.contactPhone, phoneForms(phone.data, store.country));
  }
  const [o] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, store.tenantId), eq(orders.storeId, store.id), eq(orders.orderNumber, num), proofCond))
    .limit(1);
  if (!o) throw notFound();
  return buildBuyerView(db, o);
}

/** The reduced view for the guessable fallback path: no name, no address, no history of who did what. */
export type LimitedBuyerOrderView = Omit<BuyerOrderView, "contactName" | "shippingAddress">;
export function toLimitedBuyerView(v: BuyerOrderView): LimitedBuyerOrderView {
  const { contactName: _n, shippingAddress: _a, ...rest } = v;
  void _n;
  void _a;
  // Guessable path (order number + an email or phone): also no tracking link, return reasons or store notes.
  return { ...rest, tracking: null, returns: [], invoiceNumber: null };
}

export type { Quote };
