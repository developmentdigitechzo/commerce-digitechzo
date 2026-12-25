/**
 * Product reviews. Verified purchase only: a buyer may review a product only when an order attached to their
 * account in this store was DELIVERED and contains that product. One review per buyer per product; an edit
 * sends it back to "pending". Only "approved" reviews are public, and the average is computed from approved
 * reviews alone (no review, no rating: nothing is invented).
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { buyerOrderLinks, orderItems, orders, productReviews, products, type ReviewStatus } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import type { BuyerContext } from "./buyer-auth";
import { activeProductBySlug } from "./buyer-account";
import { DomainError } from "./errors";
import { merchantNativeStore } from "./order-core";
import { zodFieldErrors } from "./validation";

export const REVIEW_BODY_MAX = 2000;
export const REVIEWS_PUBLIC_LIMIT = 20;
export const REVIEWS_PAGE_SIZE = 25;

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const reviewInput = z.object({
  rating: z.number({ error: "Choose a rating from 1 to 5." }).int("Choose a rating from 1 to 5.").min(1, "Choose a rating from 1 to 5.").max(5, "Choose a rating from 1 to 5."),
  body: z.string().trim().max(REVIEW_BODY_MAX, `Use at most ${REVIEW_BODY_MAX} characters.`).refine((v) => !CONTROL.test(v), "Remove special control characters.").default(""),
});

/** "Priya R." from "Priya Raman": never the email, never the full surname. */
export function reviewDisplayName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = (words[0] ?? "Customer").slice(0, 30);
  const initial = words.length > 1 ? ` ${Array.from(words[words.length - 1]!)[0]!.toUpperCase()}.` : "";
  return `${first}${initial}`;
}

/** The delivered order (attached to this account) that proves the purchase, or null. */
async function verifyingOrderId(db: Db, ctx: BuyerContext, productId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: orders.id })
    .from(buyerOrderLinks)
    .innerJoin(orders, and(eq(orders.tenantId, buyerOrderLinks.tenantId), eq(orders.storeId, buyerOrderLinks.storeId), eq(orders.id, buyerOrderLinks.orderId)))
    .innerJoin(orderItems, and(eq(orderItems.tenantId, orders.tenantId), eq(orderItems.storeId, orders.storeId), eq(orderItems.orderId, orders.id)))
    .where(
      and(
        eq(buyerOrderLinks.tenantId, ctx.tenantId),
        eq(buyerOrderLinks.storeId, ctx.storeId),
        eq(buyerOrderLinks.accountId, ctx.accountId),
        eq(orders.status, "delivered"),
        eq(orderItems.productId, productId),
      ),
    )
    .orderBy(desc(orders.deliveredAt))
    .limit(1);
  return row?.id ?? null;
}

export interface MyReviewState {
  /** True when a delivered order of this buyer contains the product. */
  eligible: boolean;
  review: { rating: number; body: string; status: ReviewStatus } | null;
}

export async function getMyReviewState(db: Db, ctx: BuyerContext, productSlug: string): Promise<MyReviewState> {
  const product = await activeProductBySlug(db, ctx, productSlug);
  if (!product) return { eligible: false, review: null };
  const [mine] = await db
    .select({ rating: productReviews.rating, body: productReviews.body, status: productReviews.status })
    .from(productReviews)
    .where(and(eq(productReviews.tenantId, ctx.tenantId), eq(productReviews.storeId, ctx.storeId), eq(productReviews.accountId, ctx.accountId), eq(productReviews.productId, product.id)))
    .limit(1);
  return { eligible: Boolean(await verifyingOrderId(db, ctx, product.id)), review: mine ?? null };
}

/** Creates or replaces the buyer's review of a product. It is "pending" until the store approves it; one the store HID stays hidden. */
export async function submitReview(db: Db, ctx: BuyerContext, productSlug: string, input: unknown, now = new Date()): Promise<{ status: ReviewStatus }> {
  const parsed = reviewInput.safeParse(input);
  if (!parsed.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  const product = await activeProductBySlug(db, ctx, productSlug);
  if (!product) throw new DomainError("not_found", "That product is no longer available.");
  const orderId = await verifyingOrderId(db, ctx, product.id);
  if (!orderId) throw new DomainError("forbidden", "Only customers whose order of this product was delivered can review it.");
  await db
    .insert(productReviews)
    .values({ tenantId: ctx.tenantId, storeId: ctx.storeId, productId: product.id, accountId: ctx.accountId, orderId, rating: parsed.data.rating, body: parsed.data.body, displayName: reviewDisplayName(ctx.name) })
    .onConflictDoUpdate({
      target: [productReviews.accountId, productReviews.productId],
      set: { rating: parsed.data.rating, body: parsed.data.body, displayName: reviewDisplayName(ctx.name), orderId, status: sql`case when ${productReviews.status} = 'hidden' then 'hidden' else 'pending' end`, moderatedAt: sql`case when ${productReviews.status} = 'hidden' then ${productReviews.moderatedAt} else null end`, moderatedByUserId: sql`case when ${productReviews.status} = 'hidden' then ${productReviews.moderatedByUserId} else null end`, updatedAt: now },
    });
  return { status: "pending" };
}

export interface PublicReview {
  displayName: string;
  rating: number;
  body: string;
  createdAt: Date;
}
export interface PublicReviews {
  /** Number of approved reviews. */
  count: number;
  /** One decimal. Null when there is no approved review (never a made-up number). */
  average: number | null;
  items: PublicReview[];
}

/** Approved reviews of an active product, newest first (bounded). No authentication: store comes from the route. */
export async function listPublicReviews(db: Db, store: { id: string; tenantId: string }, productSlug: string): Promise<PublicReviews> {
  const product = await activeProductBySlug(db, { tenantId: store.tenantId, storeId: store.id }, productSlug);
  if (!product) return { count: 0, average: null, items: [] };
  const where = and(eq(productReviews.tenantId, store.tenantId), eq(productReviews.storeId, store.id), eq(productReviews.productId, product.id), eq(productReviews.status, "approved"));
  const [agg] = await db.select({ n: sql<number>`count(*)::int`, avg: sql<string | null>`avg(${productReviews.rating})` }).from(productReviews).where(where);
  const count = agg?.n ?? 0;
  if (count === 0) return { count: 0, average: null, items: [] };
  const items = await db
    .select({ displayName: productReviews.displayName, rating: productReviews.rating, body: productReviews.body, createdAt: productReviews.createdAt })
    .from(productReviews)
    .where(where)
    .orderBy(desc(productReviews.createdAt), desc(productReviews.id))
    .limit(REVIEWS_PUBLIC_LIMIT);
  return { count, average: Math.round(Number(agg!.avg) * 10) / 10, items };
}

/* ----------------------------------------------------------------- merchant */

const REVIEW_STATUSES: readonly ReviewStatus[] = ["pending", "approved", "hidden"];

export interface ModerationRow {
  id: string;
  productName: string;
  productId: string;
  displayName: string;
  rating: number;
  body: string;
  status: ReviewStatus;
  createdAt: Date;
  updatedAt: Date;
}

export async function listReviewsForModeration(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  opts: { status?: string; page?: number } = {},
): Promise<{ rows: ModerationRow[]; total: number; page: number; totalPages: number; pendingCount: number }> {
  authorize(ctx, "reviews.moderate");
  await merchantNativeStore(db, ctx, storeId);
  const status = REVIEW_STATUSES.find((s) => s === opts.status);
  const scope = and(eq(productReviews.tenantId, ctx.tenantId), eq(productReviews.storeId, storeId));
  const where = and(scope, status ? eq(productReviews.status, status) : undefined);
  const [[{ total } = { total: 0 }], [{ pending } = { pending: 0 }]] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(productReviews).where(where),
    db.select({ pending: sql<number>`count(*)::int` }).from(productReviews).where(and(scope, eq(productReviews.status, "pending"))),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / REVIEWS_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(Number(opts.page)) || 1), totalPages);
  const rows = await db
    .select({
      id: productReviews.id,
      productName: products.name,
      productId: productReviews.productId,
      displayName: productReviews.displayName,
      rating: productReviews.rating,
      body: productReviews.body,
      status: productReviews.status,
      createdAt: productReviews.createdAt,
      updatedAt: productReviews.updatedAt,
    })
    .from(productReviews)
    .innerJoin(products, and(eq(products.tenantId, productReviews.tenantId), eq(products.storeId, productReviews.storeId), eq(products.id, productReviews.productId)))
    .where(where)
    .orderBy(desc(productReviews.updatedAt), desc(productReviews.id))
    .limit(REVIEWS_PAGE_SIZE)
    .offset((page - 1) * REVIEWS_PAGE_SIZE);
  return { rows, total, page, totalPages, pendingCount: pending };
}

/** Approve (show publicly) or hide a review. Repeating the same decision changes nothing. */
export async function moderateReview(db: Db, ctx: TenantContext, storeId: string, reviewId: string, decision: "approved" | "hidden", now = new Date()): Promise<void> {
  authorize(ctx, "reviews.moderate");
  await merchantNativeStore(db, ctx, storeId);
  if (decision !== "approved" && decision !== "hidden") throw new DomainError("validation", "Choose approve or hide.");
  if (!z.uuid().safeParse(reviewId).success) throw new DomainError("not_found", "Review not found.");
  const where = and(eq(productReviews.tenantId, ctx.tenantId), eq(productReviews.storeId, storeId), eq(productReviews.id, reviewId));
  await db.transaction(async (tx) => {
    const [current] = await tx.select({ status: productReviews.status }).from(productReviews).where(where).for("update").limit(1);
    if (!current) throw new DomainError("not_found", "Review not found.");
    if (current.status === decision) return;
    await tx.update(productReviews).set({ status: decision, moderatedAt: now, moderatedByUserId: ctx.userId, updatedAt: now }).where(where);
    await recordAudit(tx as unknown as Db, { tenantId: ctx.tenantId, storeId, actorType: "user", actorId: ctx.userId, action: `review.${decision}`, targetType: "product_review", targetId: reviewId, summary: { from: current.status } });
  });
}
