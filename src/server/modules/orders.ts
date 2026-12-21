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
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import {
  orderEvents,
  orderItems,
  orders,
  payments,
  storeCommerceSettings,
  storeCustomers,
  stores,
  type Order,
  type OrderEvent,
  type OrderItem,
  type OrderStatus,
  type Payment,
  type ShippingAddress,
  type StoreCustomer,
} from "@/server/db/schema";
import { getPaymentProvider, onlinePaymentProviderId } from "@/server/payments";
import { randomToken, safeEqual, sha256 } from "@/server/security/crypto";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { applyStockDelta } from "./catalogue";
import { DomainError } from "./errors";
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
  priceCart,
  type Quote,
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
});

const placeOrderInput = z.object({
  storeId: z.uuid("Store not found."),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Idempotency key must be 8 to 128 characters.")
    .max(128, "Idempotency key must be 8 to 128 characters.")
    .regex(/^[A-Za-z0-9._:-]+$/, "Use letters, numbers and . _ : - only."),
  lines: cartLinesSchema,
  customer: customerInput,
  shippingAddress: addressInput,
  paymentMethod: z.enum(["cod", "online"], { error: "Choose a payment method." }),
  /** Optional: the total the buyer saw. A different server total refuses the order instead of charging more. */
  expectedTotalMinor: z.number().int().min(0).max(MAX_MINOR).optional(),
});
export type PlaceOrderInput = z.input<typeof placeOrderInput>;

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
const ACCESS_TOKEN_SHAPE = /^[A-Za-z0-9_-]{32}$/;
const newAccessToken = () => randomToken(ACCESS_TOKEN_BYTES);
export const hashAccessToken = (token: string) => sha256(`order-access:${token}`);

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
  // The raw token was never stored, so a replay hands out a new one (the old link stops working).
  const accessToken = newAccessToken();
  const [rotated] = await db
    .update(orders)
    .set({ accessTokenHash: hashAccessToken(accessToken) })
    .where(and(eq(orders.tenantId, existing.tenantId), eq(orders.storeId, existing.storeId), eq(orders.id, existing.id)))
    .returning();
  return loadPlaced(db, rotated ?? existing, true, accessToken);
}

async function upsertCustomer(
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
  const data = parse(placeOrderInput, input);
  const lines = mergeCartLines(data.lines);
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify({
        l: [...lines].sort((a, b) => (a.variantId < b.variantId ? -1 : 1)),
        c: [data.customer.name, data.customer.email ?? null, data.customer.phone ?? null],
        a: data.shippingAddress,
        m: data.paymentMethod,
      }),
    )
    .digest("hex");

  const replay = await findByIdempotencyKey(db, data.storeId, data.idempotencyKey, requestHash);
  if (replay) return replay;
  await loadOrderableStore(db, data.storeId); // fail fast with a clear reason (draft, paused, closed)
  const accessToken = newAccessToken();

  try {
    return await db.transaction(async (tx) => {
      const t = asDb(tx);
      const now = new Date();
      const store = await loadOrderableStore(t, data.storeId);
      const scope = { tenantId: store.tenantId, storeId: store.id };
      const settings = await ensureCommerceSettings(t, store.tenantId, store.id);

      const available = methodsAvailable(settings);
      if (data.paymentMethod === "cod" && !available.cod) {
        throw new DomainError("validation", "Cash on delivery is not offered by this store.", { paymentMethod: "Choose another payment method." });
      }
      if (data.paymentMethod === "online" && !available.online) {
        throw new DomainError("unavailable", "Online payment is not available for this store.", { paymentMethod: "Choose another payment method." });
      }

      const quote = await priceCart(t, store, settings, lines);
      if (!quote.orderable) throw new CartNotOrderableError(quote);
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
          if (e instanceof DomainError && e.code === "conflict") throw new CartNotOrderableError(await priceCart(t, store, settings, lines));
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
      const address: ShippingAddress = {
        line1: data.shippingAddress.line1,
        ...(data.shippingAddress.line2 && { line2: data.shippingAddress.line2 }),
        city: data.shippingAddress.city,
        ...(data.shippingAddress.state && { state: data.shippingAddress.state }),
        postalCode: data.shippingAddress.postalCode,
        country: data.shippingAddress.country,
      };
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
          })),
        )
        .returning();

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

      await appendOrderEvent(t, { ...scope, orderId: order!.id }, { type: "placed", toStatus: "placed", paymentTo: created.status, actor: { type: "buyer" } });
      await auditOrder(t, scope, { type: "system" }, "order.placed", order!.id, {
        orderNumber,
        totalMinor: quote.totalMinor,
        currency: quote.currency,
        paymentMethod: data.paymentMethod,
        lines: quote.lines.length,
      });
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
  return { order, items, payments: pays, events: evs };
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
export async function advanceOrderStatus(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  orderId: string,
  to: OrderStatus,
): Promise<Order> {
  authorize(ctx, "orders.write");
  await merchantNativeStore(db, ctx, storeId);
  const target = parse(z.enum(["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"]), to);
  if (target === "cancelled") return cancelOrder(db, ctx, storeId, orderId);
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
    const [row] = await t
      .update(orders)
      .set({ status: target, [stamp]: now, updatedAt: now })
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
    if (target === "delivered") await emitOrderEvent(t, row, "order_completed", now);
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
  if (order.status !== "shipped" && order.status !== "delivered") {
    throw new DomainError("conflict", "Cash can be marked as collected once the order has shipped.");
  }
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
 * Records that a paid order was refunded. This only RECORDS the status: no money is moved by this
 * system (no refund provider exists). The merchant refunds outside DigiTechzo and notes it here.
 */
export async function recordRefund(db: Db, ctx: TenantContext, storeId: string, orderId: string): Promise<Order> {
  authorize(ctx, "orders.refund");
  await merchantNativeStore(db, ctx, storeId);
  const order = await loadOrder(db, ctx.tenantId, storeId, orderId);
  if (order.paymentStatus === "refunded") return order;
  assertTransition(paymentTransitions, order.paymentStatus, "refunded", "Payment");
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const [row] = await t
      .update(orders)
      .set({ paymentStatus: "refunded", attentionReason: null, updatedAt: now })
      .where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.id, order.id), eq(orders.paymentStatus, "paid")))
      .returning();
    if (!row) throw new DomainError("conflict", "This order changed while you were updating it. Refresh and try again.");
    await t
      .update(payments)
      .set({ status: "refunded", updatedAt: now })
      .where(and(eq(payments.tenantId, ctx.tenantId), eq(payments.storeId, storeId), eq(payments.orderId, order.id), eq(payments.status, "paid")));
    const scope = { tenantId: ctx.tenantId, storeId, orderId: order.id };
    await appendOrderEvent(t, scope, { type: "payment_changed", paymentFrom: "paid", paymentTo: "refunded", actor: { type: "user", id: ctx.userId }, note: "Recorded only; no money moved by DigiTechzo." });
    await auditOrder(t, scope, { type: "user", id: ctx.userId }, "order.refund_recorded", order.id, { orderNumber: order.orderNumber });
    return row;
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
  items: { productName: string; variantTitle: string; optionValues: Record<string, string>; quantity: number; unitPriceMinor: number; lineTotalMinor: number }[];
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
    items: items.map((i) => ({
      productName: i.productName,
      variantTitle: i.variantTitle,
      optionValues: i.optionValues,
      quantity: i.quantity,
      unitPriceMinor: i.unitPriceMinor,
      lineTotalMinor: i.lineTotalMinor,
    })),
    // Merchant notes and actors stay private; the buyer sees what happened and when.
    timeline: evs
      .filter((e) => e.type !== "payment_rejected")
      .map((e) => ({ status: e.toStatus, paymentStatus: e.paymentTo, at: e.createdAt })),
  };
}

async function nativeStoreRow(db: Db, storeId: string) {
  if (!z.uuid().safeParse(storeId).success) return null;
  const [store] = await db.select({ id: stores.id, tenantId: stores.tenantId, mode: stores.mode }).from(stores).where(eq(stores.id, storeId)).limit(1);
  return store && store.mode === "native" ? store : null;
}

const lookupNotFound = () => new DomainError("not_found", "We could not find an order with those details.");

/**
 * Primary buyer lookup: the unguessable token from the order link. Wrong, malformed, retired, other-store
 * and other-tenant tokens are all the same not_found (no enumeration). The token is hashed before it
 * touches the database and the stored hash is compared in constant time. The calling route must rate-limit.
 * Never log the token.
 */
export async function getOrderByAccessToken(db: Db, storeId: string, token: string): Promise<BuyerOrderView> {
  if (typeof token !== "string" || !ACCESS_TOKEN_SHAPE.test(token)) throw lookupNotFound();
  const store = await nativeStoreRow(db, storeId);
  if (!store) throw lookupNotFound();
  const hash = hashAccessToken(token);
  const [o] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, store.tenantId), eq(orders.storeId, store.id), eq(orders.accessTokenHash, hash)))
    .limit(1);
  if (!o || !o.accessTokenHash || !safeEqual(o.accessTokenHash, hash)) throw lookupNotFound();
  return buildBuyerView(db, o);
}

/** Order id for a valid token (same checks as above). Used by the development-only test payment. */
export async function orderIdForAccessToken(db: Db, storeId: string, token: string): Promise<string> {
  const view = await getOrderByAccessToken(db, storeId, token);
  const store = await nativeStoreRow(db, storeId);
  const [o] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.tenantId, store!.tenantId), eq(orders.storeId, store!.id), eq(orders.orderNumber, view.orderNumber)))
    .limit(1);
  return o!.id;
}

/**
 * FALLBACK lookup for a buyer who lost the link (and for orders placed before tokens existed): the order
 * number plus the email or phone used at checkout. The order number alone proves nothing. Any mismatch
 * (wrong number, wrong proof, other store, bad input) is the same not_found. The calling route must
 * rate-limit this strictly and MUST strip contactName and shippingAddress: this path is guessable, so it
 * is limited to status and totals (see `toLimitedBuyerView`).
 */
export async function getOrderForBuyer(db: Db, storeId: string, orderNumber: number | string, proof: string): Promise<BuyerOrderView> {
  const notFound = lookupNotFound;
  if (!z.uuid().safeParse(storeId).success) throw notFound();
  const num = typeof orderNumber === "string" ? (/^#?\d{1,9}$/.test(orderNumber.trim()) ? Number(orderNumber.trim().replace("#", "")) : NaN) : orderNumber;
  if (!Number.isSafeInteger(num) || num < 1 || num > MAX_MINOR) throw notFound();
  const p = typeof proof === "string" ? proof.trim() : "";
  if (!p || p.length > 254) throw notFound();
  let proofCond;
  if (p.includes("@")) {
    const email = emailSchema.safeParse(p);
    if (!email.success) throw notFound();
    proofCond = eq(orders.contactEmail, email.data);
  } else {
    const phone = phoneSchema.safeParse(p);
    if (!phone.success) throw notFound();
    // A buyer may type the number with or without the leading "+"; match either stored form.
    const bare = phone.data.replace(/^\+/, "");
    proofCond = inArray(orders.contactPhone, [bare, `+${bare}`]);
  }
  const store = await nativeStoreRow(db, storeId);
  if (!store) throw notFound();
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
  return rest;
}

export type { Quote };
