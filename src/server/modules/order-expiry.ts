/**
 * Unpaid online orders must not hold stock forever. A bounded pass (run by the worker tick) cancels
 * online orders that are still "awaiting payment" after the store's window (or the platform default,
 * ORDER_PAYMENT_EXPIRY_MINUTES, 30 minutes) and gives their reserved stock back exactly once.
 *
 * Safety:
 *  - the order row is locked (FOR UPDATE SKIP LOCKED) and every condition is re-read under the lock, so a
 *    payment confirming at the same moment wins (we skip) and two concurrent passes never both act;
 *  - the release goes through cancelOrderInTx: a conditional status flip plus a ledger idempotency key;
 *  - cash on delivery, paid, failed and already-cancelled orders never match;
 *  - work per pass is capped (limit + wall-time stop).
 * No user context: this is a system job. A payment that arrives afterwards is recorded by
 * confirmOnlinePayment as "paid after expiry" and flagged for the merchant; the order is never reopened.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { orders, storeCommerceSettings } from "@/server/db/schema";
import { logger } from "@/server/logging";
import { PAYMENT_EXPIRED_REASON, asDb, cancelOrderInTx } from "./order-core";
import { platformExpiryMinutes } from "./order-settings";

export const EXPIRY_LIMITS = { defaultBatch: 25, maxBatch: 200 } as const;

export interface ExpirySummary {
  scanned: number;
  expired: number;
  /** Skipped because another pass or a payment held the order, or it changed first. Harmless. */
  skipped: number;
  failed: number;
}

export async function expireUnpaidOrders(
  db: Db,
  opts: { now?: Date; limit?: number; defaultMinutes?: number; shouldStop?: () => boolean } = {},
): Promise<ExpirySummary> {
  const now = opts.now ?? new Date();
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? EXPIRY_LIMITS.defaultBatch), 1), EXPIRY_LIMITS.maxBatch);
  const defaultMinutes = opts.defaultMinutes ?? platformExpiryMinutes();
  const nowIso = now.toISOString();

  // Due = placed_at + window <= now. The window is the store's setting or the platform default.
  const due = await db
    .select({ id: orders.id, tenantId: orders.tenantId, storeId: orders.storeId, minutes: storeCommerceSettings.unpaidOrderExpiryMinutes })
    .from(orders)
    .leftJoin(storeCommerceSettings, and(eq(storeCommerceSettings.tenantId, orders.tenantId), eq(storeCommerceSettings.storeId, orders.storeId)))
    .where(
      and(
        eq(orders.status, "placed"),
        eq(orders.paymentMethod, "online"),
        eq(orders.paymentStatus, "awaiting_payment"),
        sql`${orders.placedAt} + make_interval(mins => coalesce(${storeCommerceSettings.unpaidOrderExpiryMinutes}, ${defaultMinutes}::int)) <= ${nowIso}::timestamptz`,
      ),
    )
    .orderBy(asc(orders.placedAt))
    .limit(limit);

  const summary: ExpirySummary = { scanned: due.length, expired: 0, skipped: 0, failed: 0 };
  for (const d of due) {
    if (opts.shouldStop?.()) break;
    try {
      const done = await db.transaction(async (tx) => {
        const t = asDb(tx);
        const [locked] = await t
          .select()
          .from(orders)
          .where(and(eq(orders.tenantId, d.tenantId), eq(orders.storeId, d.storeId), eq(orders.id, d.id)))
          .for("update", { skipLocked: true })
          .limit(1);
        // Re-check under the lock: a payment or a merchant action may have just changed the order.
        if (!locked || locked.status !== "placed" || locked.paymentMethod !== "online" || locked.paymentStatus !== "awaiting_payment") return false;
        const minutes = d.minutes ?? defaultMinutes;
        if (locked.placedAt.getTime() + minutes * 60_000 > now.getTime()) return false;
        const cancelled = await cancelOrderInTx(t, { tenantId: d.tenantId, storeId: d.storeId, orderId: d.id }, { type: "system" }, PAYMENT_EXPIRED_REASON, now);
        return cancelled !== null;
      });
      if (done) summary.expired++;
      else summary.skipped++;
    } catch (error) {
      summary.failed++;
      // Ids only; never buyer data.
      logger.error("unpaid order expiry failed", { orderId: d.id, error });
    }
  }
  return summary;
}
