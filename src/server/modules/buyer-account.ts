/**
 * What a signed-in buyer can do in their account: saved addresses, order history, cancel requests,
 * "buy again" and the wishlist. Every function takes the server-resolved BuyerContext and filters by
 * tenant + store + account, so another store's data (even of the same merchant) reads as missing.
 */
import { requestReturnForOwnOrder, type ReturnInput } from "./order-returns";
import { and, asc, desc, eq, inArray, notExists, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import {
  buyerAddresses,
  buyerCancelRequests,
  buyerOrderLinks,
  orderItems,
  orders,
  products,
  wishlistItems,
  type BuyerAddress,
  type Order,
} from "@/server/db/schema";
import { recordAudit } from "./audit";
import { buyerPhoneSchema, type BuyerContext } from "./buyer-auth";
import { DomainError } from "./errors";
import { buildBuyerView, type BuyerOrderView } from "./orders";
import { canTransition, orderTransitions } from "./state-machines";
import { listPublicProducts, type PublicProductCard } from "./storefront";
import { visibleText, zodFieldErrors } from "./validation";

export const MAX_ADDRESSES = 10;
export const MAX_WISHLIST = 100;
export const ORDERS_PAGE_SIZE = 10;
const CLAIM_BATCH = 200;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const CONTROL = /[\u0000-\u001f\u007f]/;
const plain = (max: number) => z.string().trim().max(max).refine((v) => !CONTROL.test(v), "Remove special control characters.");
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const uuid = z.uuid();

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(r.error));
  return r.data;
}

/* ---------------------------------------------------------------- addresses */

const addressSchema = z.object({
  recipientName: visibleText(2, 100, "Enter the name of the person receiving the parcel."),
  phone: buyerPhoneSchema,
  line1: visibleText(3, 200, "Enter the street address.").refine((v) => !CONTROL.test(v), "Remove special control characters."),
  line2: z.preprocess(blank, plain(200).optional()),
  city: visibleText(2, 100, "Enter the city.").refine((v) => !CONTROL.test(v), "Remove special control characters."),
  state: z.preprocess(blank, plain(100).optional()),
  postalCode: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 -]{1,18}[A-Za-z0-9]$/, "Enter a valid postal code."),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Use a 2-letter country code."),
  isDefault: z.boolean().default(false),
});
export type BuyerAddressInput = z.input<typeof addressSchema>;

const addrScope = (ctx: BuyerContext) => and(eq(buyerAddresses.tenantId, ctx.tenantId), eq(buyerAddresses.storeId, ctx.storeId), eq(buyerAddresses.accountId, ctx.accountId));

/** Default first, then newest. Bounded by MAX_ADDRESSES. */
export async function listBuyerAddresses(db: Db, ctx: BuyerContext): Promise<BuyerAddress[]> {
  return db.select().from(buyerAddresses).where(addrScope(ctx)).orderBy(desc(buyerAddresses.isDefault), desc(buyerAddresses.createdAt), asc(buyerAddresses.id)).limit(MAX_ADDRESSES);
}

async function clearDefault(tx: Tx, ctx: BuyerContext) {
  await tx.update(buyerAddresses).set({ isDefault: false }).where(and(addrScope(ctx), eq(buyerAddresses.isDefault, true)));
}

/** Creates (no id) or updates (id) an address. The first address becomes the default. */
export async function saveBuyerAddress(db: Db, ctx: BuyerContext, input: unknown, addressId?: string, now = new Date()): Promise<BuyerAddress> {
  const data = parse(addressSchema, input);
  if (addressId !== undefined && !uuid.safeParse(addressId).success) throw new DomainError("not_found", "Address not found.");
  return db.transaction(async (tx) => {
    // Serialises this account's address changes, so the count limit and the single default hold under concurrency.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`buyer-addr:${ctx.accountId}`}))`);
    const existing = await tx.select({ id: buyerAddresses.id, isDefault: buyerAddresses.isDefault }).from(buyerAddresses).where(addrScope(ctx)).limit(MAX_ADDRESSES + 1);
    const current = addressId ? existing.find((a) => a.id === addressId) : undefined;
    if (addressId && !current) throw new DomainError("not_found", "Address not found.");
    if (!addressId && existing.length >= MAX_ADDRESSES) throw new DomainError("limit_reached", `You can save up to ${MAX_ADDRESSES} addresses. Remove one to add another.`);
    const makeDefault = data.isDefault || existing.length === 0 || Boolean(current?.isDefault);
    if (makeDefault) await clearDefault(tx, ctx);
    const values = { recipientName: data.recipientName, phone: data.phone ?? null, line1: data.line1, line2: data.line2 ?? null, city: data.city, state: data.state ?? null, postalCode: data.postalCode, country: data.country, isDefault: makeDefault, updatedAt: now };
    const [row] = addressId
      ? await tx.update(buyerAddresses).set(values).where(and(addrScope(ctx), eq(buyerAddresses.id, addressId))).returning()
      : await tx.insert(buyerAddresses).values({ ...values, tenantId: ctx.tenantId, storeId: ctx.storeId, accountId: ctx.accountId }).returning();
    return row!;
  });
}

export async function setDefaultBuyerAddress(db: Db, ctx: BuyerContext, addressId: string): Promise<void> {
  if (!uuid.safeParse(addressId).success) throw new DomainError("not_found", "Address not found.");
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`buyer-addr:${ctx.accountId}`}))`);
    const [a] = await tx.select({ id: buyerAddresses.id }).from(buyerAddresses).where(and(addrScope(ctx), eq(buyerAddresses.id, addressId))).limit(1);
    if (!a) throw new DomainError("not_found", "Address not found.");
    await clearDefault(tx, ctx);
    await tx.update(buyerAddresses).set({ isDefault: true, updatedAt: new Date() }).where(and(addrScope(ctx), eq(buyerAddresses.id, addressId)));
  });
}

/** Removing the default promotes the newest remaining address. Removing a missing address changes nothing. */
export async function deleteBuyerAddress(db: Db, ctx: BuyerContext, addressId: string): Promise<void> {
  if (!uuid.safeParse(addressId).success) return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`buyer-addr:${ctx.accountId}`}))`);
    const [gone] = await tx.delete(buyerAddresses).where(and(addrScope(ctx), eq(buyerAddresses.id, addressId))).returning({ isDefault: buyerAddresses.isDefault });
    if (!gone?.isDefault) return;
    const [next] = await tx.select({ id: buyerAddresses.id }).from(buyerAddresses).where(addrScope(ctx)).orderBy(desc(buyerAddresses.createdAt)).limit(1);
    if (next) await tx.update(buyerAddresses).set({ isDefault: true }).where(and(addrScope(ctx), eq(buyerAddresses.id, next.id)));
  });
}

/* ------------------------------------------------------------------- orders */

const linkScope = (ctx: BuyerContext) => and(eq(buyerOrderLinks.tenantId, ctx.tenantId), eq(buyerOrderLinks.storeId, ctx.storeId), eq(buyerOrderLinks.accountId, ctx.accountId));

/**
 * Attaches an order that was just placed by this signed-in buyer. The caller must hold proof that this
 * browser placed it (the checkout response for that order). An order already attached to anyone stays as is.
 */
export async function linkOrderToBuyer(db: Db, ctx: BuyerContext, orderId: string): Promise<void> {
  if (!uuid.safeParse(orderId).success) return;
  const [o] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, ctx.storeId), eq(orders.id, orderId))).limit(1);
  if (!o) return;
  await db.insert(buyerOrderLinks).values({ orderId: o.id, tenantId: ctx.tenantId, storeId: ctx.storeId, accountId: ctx.accountId, source: "signed_in" }).onConflictDoNothing();
}

/**
 * Attaches guest orders of THIS store whose checkout email equals the account's email. A BuyerContext exists
 * only for a confirmed email (resolveBuyerSession), which is the whole safety rule: an unconfirmed account can
 * never claim anyone's orders. Idempotent and bounded (newest CLAIM_BATCH per call). Returns how many were added.
 */
export async function claimGuestOrders(db: Db, ctx: BuyerContext): Promise<number> {
  const candidates = await db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.tenantId, ctx.tenantId),
        eq(orders.storeId, ctx.storeId),
        eq(orders.contactEmail, ctx.email),
        notExists(db.select({ x: sql`1` }).from(buyerOrderLinks).where(eq(buyerOrderLinks.orderId, orders.id))),
      ),
    )
    .orderBy(desc(orders.placedAt))
    .limit(CLAIM_BATCH);
  if (candidates.length === 0) return 0;
  const added = await db
    .insert(buyerOrderLinks)
    .values(candidates.map((c) => ({ orderId: c.id, tenantId: ctx.tenantId, storeId: ctx.storeId, accountId: ctx.accountId, source: "verified_email" as const })))
    .onConflictDoNothing()
    .returning({ id: buyerOrderLinks.orderId });
  return added.length;
}

export interface BuyerOrderRow {
  orderNumber: number;
  status: Order["status"];
  shippingMethod: Order["shippingMethod"];
  paymentStatus: Order["paymentStatus"];
  totalMinor: number;
  currency: string;
  placedAt: Date;
  itemCount: number;
}

export async function listBuyerOrders(db: Db, ctx: BuyerContext, pageInput = 1): Promise<{ rows: BuyerOrderRow[]; total: number; page: number; totalPages: number }> {
  const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)::int` }).from(buyerOrderLinks).where(linkScope(ctx));
  const totalPages = Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(Number(pageInput)) || 1), totalPages);
  const rows = await db
    .select({ id: orders.id, orderNumber: orders.orderNumber, status: orders.status, shippingMethod: orders.shippingMethod, paymentStatus: orders.paymentStatus, totalMinor: orders.totalMinor, currency: orders.currency, placedAt: orders.placedAt })
    .from(buyerOrderLinks)
    .innerJoin(orders, and(eq(orders.tenantId, buyerOrderLinks.tenantId), eq(orders.storeId, buyerOrderLinks.storeId), eq(orders.id, buyerOrderLinks.orderId)))
    .where(linkScope(ctx))
    .orderBy(desc(orders.placedAt), desc(orders.orderNumber))
    .limit(ORDERS_PAGE_SIZE)
    .offset((page - 1) * ORDERS_PAGE_SIZE);
  const counts = rows.length
    ? await db
        .select({ orderId: orderItems.orderId, n: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int` })
        .from(orderItems)
        .where(and(eq(orderItems.tenantId, ctx.tenantId), eq(orderItems.storeId, ctx.storeId), inArray(orderItems.orderId, rows.map((r) => r.id))))
        .groupBy(orderItems.orderId)
    : [];
  const by = new Map(counts.map((c) => [c.orderId, Number(c.n)]));
  return { total, page, totalPages, rows: rows.map(({ id, ...r }) => ({ ...r, itemCount: by.get(id) ?? 0 })) };
}

/** The order row, only when it is attached to this account in this store. Anything else is not_found. */
async function ownedOrder(db: Db, ctx: BuyerContext, orderNumber: number | string): Promise<Order> {
  const n = typeof orderNumber === "number" ? orderNumber : /^\d{1,9}$/.test(String(orderNumber)) ? Number(orderNumber) : NaN;
  const missing = () => new DomainError("not_found", "Order not found.");
  if (!Number.isSafeInteger(n) || n < 1) throw missing();
  const [row] = await db
    .select({ o: orders })
    .from(buyerOrderLinks)
    .innerJoin(orders, and(eq(orders.tenantId, buyerOrderLinks.tenantId), eq(orders.storeId, buyerOrderLinks.storeId), eq(orders.id, buyerOrderLinks.orderId)))
    .where(and(linkScope(ctx), eq(orders.orderNumber, n)))
    .limit(1);
  if (!row) throw missing();
  return row.o;
}

export interface BuyerOrderDetail {
  view: BuyerOrderView;
  /** True when the order can still be cancelled by the store and no request is open. */
  canRequestCancel: boolean;
  cancelRequestedAt: Date | null;
  /** Products of a delivered order the buyer may review (slug null when the product is no longer on sale). */
  products: { productId: string; slug: string | null; name: string }[];
}

export async function getBuyerOrder(db: Db, ctx: BuyerContext, orderNumber: number | string): Promise<BuyerOrderDetail> {
  const o = await ownedOrder(db, ctx, orderNumber);
  const [view, [req], items] = await Promise.all([
    buildBuyerView(db, o),
    db.select({ at: buyerCancelRequests.createdAt }).from(buyerCancelRequests).where(and(eq(buyerCancelRequests.tenantId, ctx.tenantId), eq(buyerCancelRequests.storeId, ctx.storeId), eq(buyerCancelRequests.orderId, o.id))).limit(1),
    db
      .select({ productId: orderItems.productId, name: orderItems.productName, slug: products.slug, status: products.status })
      .from(orderItems)
      .leftJoin(products, and(eq(products.tenantId, orderItems.tenantId), eq(products.storeId, orderItems.storeId), eq(products.id, orderItems.productId)))
      .where(and(eq(orderItems.tenantId, ctx.tenantId), eq(orderItems.storeId, ctx.storeId), eq(orderItems.orderId, o.id)))
      .orderBy(asc(orderItems.createdAt))
      .limit(60),
  ]);
  const seen = new Set<string>();
  const prods = items.filter((i) => (seen.has(i.productId) ? false : (seen.add(i.productId), true))).map((i) => ({ productId: i.productId, name: i.name, slug: i.status === "active" ? i.slug : null }));
  const cancellable = canTransition(orderTransitions, o.status, "cancelled");
  return { view, canRequestCancel: cancellable && !req, cancelRequestedAt: req?.at ?? null, products: prods };
}

/**
 * Records the buyer's wish to cancel. Allowed only while the order's state machine still permits a
 * cancellation (placed, confirmed, packed). It does NOT cancel anything: the store decides. One per order.
 */
export async function requestOrderCancel(db: Db, ctx: BuyerContext, orderNumber: number | string, reasonInput?: string): Promise<void> {
  const reason = parse(z.preprocess(blank, plain(300).optional()), reasonInput);
  const o = await ownedOrder(db, ctx, orderNumber);
  if (!canTransition(orderTransitions, o.status, "cancelled")) {
    throw new DomainError("invalid_transition", o.status === "cancelled" ? "This order is already cancelled." : "This order has already shipped, so it can no longer be cancelled here. Contact the store.");
  }
  await db.transaction(async (tx) => {
    const [row] = await tx.insert(buyerCancelRequests).values({ orderId: o.id, tenantId: ctx.tenantId, storeId: ctx.storeId, accountId: ctx.accountId, reason: reason ?? null }).onConflictDoNothing().returning({ id: buyerCancelRequests.orderId });
    if (!row) return; // already requested
    await recordAudit(tx as unknown as Db, { tenantId: ctx.tenantId, storeId: ctx.storeId, actorType: "system", actorId: null, action: "order.cancel_requested_by_buyer", targetType: "order", targetId: o.id, summary: { orderNumber: o.orderNumber } });
  });
}

/** Return request for one of the buyer's own orders: same window and quantity rules as the private order link. */
export async function requestBuyerReturn(db: Db, ctx: BuyerContext, orderNumber: number | string, input: ReturnInput): Promise<void> {
  await requestReturnForOwnOrder(db, await ownedOrder(db, ctx, orderNumber), input);
}

/** Open buyer cancel request for an order (merchant order page). Caller has already authorised and scoped the order. */
export async function getCancelRequestForOrder(db: Db, scope: { tenantId: string; storeId: string; orderId: string }): Promise<{ reason: string | null; createdAt: Date } | null> {
  const [r] = await db
    .select({ reason: buyerCancelRequests.reason, createdAt: buyerCancelRequests.createdAt })
    .from(buyerCancelRequests)
    .where(and(eq(buyerCancelRequests.tenantId, scope.tenantId), eq(buyerCancelRequests.storeId, scope.storeId), eq(buyerCancelRequests.orderId, scope.orderId)))
    .limit(1);
  return r ?? null;
}

/** "Buy again": the order's lines as cart lines. Prices and availability are NOT taken from the order; the caller re-quotes them. */
export async function reorderLines(db: Db, ctx: BuyerContext, orderNumber: number | string): Promise<{ variantId: string; quantity: number }[]> {
  const o = await ownedOrder(db, ctx, orderNumber);
  return db
    .select({ variantId: orderItems.variantId, quantity: orderItems.quantity })
    .from(orderItems)
    .where(and(eq(orderItems.tenantId, ctx.tenantId), eq(orderItems.storeId, ctx.storeId), eq(orderItems.orderId, o.id)))
    .orderBy(asc(orderItems.createdAt))
    .limit(30);
}

/* ----------------------------------------------------------------- wishlist */

const wishScope = (ctx: BuyerContext) => and(eq(wishlistItems.tenantId, ctx.tenantId), eq(wishlistItems.storeId, ctx.storeId), eq(wishlistItems.accountId, ctx.accountId));

/** An active product of the buyer's store by slug, or null. */
export async function activeProductBySlug(db: Db, scope: { tenantId: string; storeId: string }, slugInput: string): Promise<{ id: string; slug: string; name: string } | null> {
  const slug = String(slugInput ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().toLowerCase().slice(0, 80);
  if (!slug) return null;
  const [p] = await db
    .select({ id: products.id, slug: products.slug, name: products.name })
    .from(products)
    .where(and(eq(products.tenantId, scope.tenantId), eq(products.storeId, scope.storeId), eq(products.slug, slug), eq(products.status, "active")))
    .limit(1);
  return p ?? null;
}

/** Adds (on) or removes (off). Idempotent. Returns the resulting state. */
export async function setWishlist(db: Db, ctx: BuyerContext, productSlug: string, on: boolean): Promise<boolean> {
  const product = await activeProductBySlug(db, ctx, productSlug);
  if (!product) {
    if (on) throw new DomainError("not_found", "That product is no longer available.");
    return false;
  }
  if (!on) {
    await db.delete(wishlistItems).where(and(wishScope(ctx), eq(wishlistItems.productId, product.id)));
    return false;
  }
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`buyer-wish:${ctx.accountId}`}))`);
    const [{ n } = { n: 0 }] = await tx.select({ n: sql<number>`count(*)::int` }).from(wishlistItems).where(wishScope(ctx));
    const [has] = await tx.select({ id: wishlistItems.id }).from(wishlistItems).where(and(wishScope(ctx), eq(wishlistItems.productId, product.id))).limit(1);
    if (has) return;
    if (n >= MAX_WISHLIST) throw new DomainError("limit_reached", `Your wishlist can hold up to ${MAX_WISHLIST} products. Remove one to add another.`);
    await tx.insert(wishlistItems).values({ tenantId: ctx.tenantId, storeId: ctx.storeId, accountId: ctx.accountId, productId: product.id }).onConflictDoNothing();
  });
  return true;
}

/** Slugs of wished products that are still on sale (bounded by MAX_WISHLIST), newest first. */
export async function listWishlistSlugs(db: Db, ctx: BuyerContext): Promise<string[]> {
  const rows = await db
    .select({ slug: products.slug })
    .from(wishlistItems)
    .innerJoin(products, and(eq(products.tenantId, wishlistItems.tenantId), eq(products.storeId, wishlistItems.storeId), eq(products.id, wishlistItems.productId)))
    .where(and(wishScope(ctx), eq(products.status, "active")))
    .orderBy(desc(wishlistItems.createdAt))
    .limit(MAX_WISHLIST);
  return rows.map((r) => r.slug);
}

/** Wishlist as product cards with CURRENT price and stock (first 48). Products no longer on sale are left out. */
export async function listWishlistCards(db: Db, ctx: BuyerContext): Promise<PublicProductCard[]> {
  const slugs = (await listWishlistSlugs(db, ctx)).slice(0, 48);
  if (slugs.length === 0) return [];
  const page = await listPublicProducts(db, { id: ctx.storeId, tenantId: ctx.tenantId }, { slugs, pageSize: 48 });
  const order = new Map(slugs.map((s, i) => [s, i]));
  return [...page.items].sort((a, b) => (order.get(a.slug) ?? 0) - (order.get(b.slug) ?? 0));
}
