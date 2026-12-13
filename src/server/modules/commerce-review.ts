/**
 * Explicit merchant confirmation that shipping and tax were reviewed. Defaults are inert (no fee, no
 * tax), so the publish checklist cannot infer "reviewed" from the settings values: the merchant has to
 * say so, and the confirmation is stored and audited.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { storeCommerceReviews, type StoreCommerceReview } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { merchantNativeStore } from "./order-core";

export async function getCommerceReview(db: Db, ctx: TenantContext, storeId: string): Promise<StoreCommerceReview | null> {
  authorize(ctx, "orders.read");
  await merchantNativeStore(db, ctx, storeId);
  const [row] = await db
    .select()
    .from(storeCommerceReviews)
    .where(and(eq(storeCommerceReviews.tenantId, ctx.tenantId), eq(storeCommerceReviews.storeId, storeId)))
    .limit(1);
  return row ?? null;
}

/** Same permission as changing the settings themselves (store.update). Idempotent; refreshes the timestamp. */
export async function confirmShippingTaxReview(db: Db, ctx: TenantContext, storeId: string): Promise<StoreCommerceReview> {
  authorize(ctx, "store.update");
  await merchantNativeStore(db, ctx, storeId);
  const now = new Date();
  const [row] = await db
    .insert(storeCommerceReviews)
    .values({ tenantId: ctx.tenantId, storeId, shippingTaxReviewedAt: now, reviewedBy: ctx.userId })
    .onConflictDoUpdate({
      target: [storeCommerceReviews.tenantId, storeCommerceReviews.storeId],
      set: { shippingTaxReviewedAt: now, reviewedBy: ctx.userId, updatedAt: now },
    })
    .returning();
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId,
    actorType: "user",
    actorId: ctx.userId,
    action: "commerce_settings.shipping_tax_reviewed",
    targetType: "store",
    targetId: storeId,
  });
  return row!;
}
