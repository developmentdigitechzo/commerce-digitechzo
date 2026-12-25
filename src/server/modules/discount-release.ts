/** Kept apart from discounts.ts so order-core can use it without an import cycle. */
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { discountRedemptions, discounts } from "@/server/db/schema";

/**
 * Gives an order's coupon use back (order cancelled or expired). The conditional UPDATE on the redemption
 * is the exactly-once guard: only the call that flips released_at decrements the counter.
 */
export async function releaseDiscountForOrderInTx(tx: Db, scope: { tenantId: string; storeId: string; orderId: string }, now: Date): Promise<boolean> {
  const [released] = await tx
    .update(discountRedemptions)
    .set({ releasedAt: now })
    .where(and(eq(discountRedemptions.tenantId, scope.tenantId), eq(discountRedemptions.storeId, scope.storeId), eq(discountRedemptions.orderId, scope.orderId), isNull(discountRedemptions.releasedAt)))
    .returning({ discountId: discountRedemptions.discountId });
  if (!released) return false;
  await tx
    .update(discounts)
    .set({ usedCount: sql`greatest(${discounts.usedCount} - 1, 0)`, updatedAt: now })
    .where(and(eq(discounts.tenantId, scope.tenantId), eq(discounts.storeId, scope.storeId), eq(discounts.id, released.discountId)));
  return true;
}
