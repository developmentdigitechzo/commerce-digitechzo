/**
 * The one refund path. Every refund (full, partial, or for a return) goes through recordRefundInTx.
 *
 * Truthfulness: no payment provider that can send money back is connected (cash on delivery and a test
 * provider only), so every refund is stored with status "recorded": the merchant pays the customer
 * outside DigiTechzo. "sent" is reserved for a provider that confirms it moved the money.
 * The total refunded can never exceed what the order was paid (database check + locked re-read).
 */
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { orders, payments, refunds, stores, type Order, type Refund } from "@/server/db/schema";
import { enqueueEmail } from "./email-outbox";
import { oneLine } from "@/server/email/templates";
import { formatMinor } from "@/lib/money";
import { DomainError } from "./errors";
import { appendOrderEvent, auditOrder, type Actor } from "./order-core";

export const REFUND_RECORDED_NOTE = "Recorded only; no money moved by DigiTechzo.";

export interface RefundResult {
  order: Order;
  refund: Refund;
  /** True when this idempotency key had already recorded the refund: nothing changed. */
  replayed: boolean;
}

export async function storeMailInfo(tx: Db, tenantId: string, storeId: string): Promise<{ name: string; slug: string | null; timezone: string | null }> {
  const [s] = await tx.select({ name: stores.name, slug: stores.slug, timezone: stores.timezone }).from(stores).where(and(eq(stores.tenantId, tenantId), eq(stores.id, storeId))).limit(1);
  return s ?? { name: "The store", slug: null, timezone: null };
}

export async function recordRefundInTx(
  tx: Db,
  scope: { tenantId: string; storeId: string; orderId: string },
  actor: Actor,
  p: { amountMinor: number; idempotencyKey: string; returnId?: string | null; note?: string | null; now: Date },
): Promise<RefundResult> {
  const [order] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, scope.tenantId), eq(orders.storeId, scope.storeId), eq(orders.id, scope.orderId)))
    .for("update")
    .limit(1);
  if (!order) throw new DomainError("not_found", "Order not found.");
  const [prior] = await tx
    .select()
    .from(refunds)
    .where(and(eq(refunds.tenantId, scope.tenantId), eq(refunds.storeId, scope.storeId), eq(refunds.idempotencyKey, p.idempotencyKey)))
    .limit(1);
  if (prior) {
    if (prior.orderId !== order.id) throw new DomainError("conflict", "This refund request was already used for another order.");
    return { order, refund: prior, replayed: true };
  }
  if (order.paymentStatus !== "paid") {
    throw new DomainError(
      order.paymentStatus === "refunded" ? "conflict" : "invalid_transition",
      order.paymentStatus === "refunded" ? "This order is already fully refunded." : `Payment cannot move from "${order.paymentStatus}" to "refunded".`,
    );
  }
  const remaining = order.totalMinor - order.refundedMinor;
  if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor <= 0) throw new DomainError("validation", "Enter a refund amount above zero.", { amount: "Enter an amount above zero." });
  if (p.amountMinor > remaining) {
    const msg = `You can refund at most ${formatMinor(remaining, order.currency)}: that is what was paid and not yet refunded.`;
    throw new DomainError("validation", msg, { amount: msg });
  }
  const full = p.amountMinor === remaining;
  const [row] = await tx
    .update(orders)
    .set({
      refundedMinor: sql`${orders.refundedMinor} + ${p.amountMinor}`,
      ...(full ? { paymentStatus: "refunded" as const, attentionReason: null } : {}),
      updatedAt: p.now,
    })
    .where(and(eq(orders.tenantId, scope.tenantId), eq(orders.storeId, scope.storeId), eq(orders.id, order.id), eq(orders.paymentStatus, "paid"), sql`${orders.refundedMinor} + ${p.amountMinor} <= ${orders.totalMinor}`))
    .returning();
  if (!row) throw new DomainError("conflict", "This order changed while you were updating it. Refresh and try again.");
  if (full) {
    await tx
      .update(payments)
      .set({ status: "refunded", updatedAt: p.now })
      .where(and(eq(payments.tenantId, scope.tenantId), eq(payments.storeId, scope.storeId), eq(payments.orderId, order.id), eq(payments.status, "paid")));
  }
  const [refund] = await tx
    .insert(refunds)
    .values({
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      orderId: order.id,
      returnId: p.returnId ?? null,
      amountMinor: p.amountMinor,
      currency: order.currency,
      status: "recorded",
      note: p.note || null,
      idempotencyKey: p.idempotencyKey,
      createdByUserId: actor.type === "user" ? actor.id : null,
    })
    .returning();
  await appendOrderEvent(tx, scope, {
    type: full ? "payment_changed" : "refund_recorded",
    paymentFrom: "paid",
    paymentTo: full ? "refunded" : "paid",
    actor,
    note: `${full ? "" : `Partial refund of ${formatMinor(p.amountMinor, order.currency)}. `}${REFUND_RECORDED_NOTE}`,
  });
  await auditOrder(tx, scope, actor, "order.refund_recorded", order.id, {
    orderNumber: order.orderNumber,
    amountMinor: p.amountMinor,
    refundedMinor: row.refundedMinor,
    totalMinor: row.totalMinor,
    full,
    returnId: p.returnId ?? null,
  });
  if (order.contactEmail) {
    const store = await storeMailInfo(tx, scope.tenantId, scope.storeId);
    await enqueueEmail(
      tx,
      {
        tenantId: scope.tenantId,
        idempotencyKey: `order-refunded:${refund!.id}`,
        templateId: "order_refunded",
        to: order.contactEmail,
        variables: {
          storeName: oneLine(store.name, "The store"),
          recipientName: oneLine(order.contactName),
          orderNumber: String(order.orderNumber),
          amountText: formatMinor(p.amountMinor, order.currency),
          howText: "The store pays this refund to you directly. Contact the store if it does not arrive.",
        },
      },
      p.now,
    );
  }
  return { order: row, refund: refund!, replayed: false };
}

export async function listRefundsForOrder(db: Db, scope: { tenantId: string; storeId: string; orderId: string }): Promise<Refund[]> {
  return db
    .select()
    .from(refunds)
    .where(and(eq(refunds.tenantId, scope.tenantId), eq(refunds.storeId, scope.storeId), eq(refunds.orderId, scope.orderId)))
    .orderBy(asc(refunds.createdAt))
    .limit(100);
}
