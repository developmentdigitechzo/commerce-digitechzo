/**
 * Verified payment confirmation for online orders. An order is "paid" ONLY after the provider's
 * evidence verifies AND the amount, currency and order match what we recorded. Replays are
 * idempotent; wrong amounts, wrong orders and impossible transitions are rejected and recorded.
 * No user context: this is the entry point for a (future) provider webhook or return handler.
 */
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { orders, payments, stores, type Order, type Payment } from "@/server/db/schema";
import { getPaymentProvider, type PaymentProviderId } from "@/server/payments";
import { PAYMENT_EXPIRED_REASON, appendOrderEvent, asDb, auditOrder, cancelOrderInTx, emitOrderEvent, parse } from "./order-core";
import { DomainError } from "./errors";
import { canTransition, paymentTransitions } from "./state-machines";

const confirmInput = z.object({ storeId: z.uuid(), provider: z.enum(["cod", "fake"]) });

export interface ConfirmPaymentResult {
  outcome: "paid" | "failed" | "already_processed";
  order: Order;
  payment: Payment;
}

type Rejection = { rejected: "mismatch" | "invalid_transition" };

export async function confirmOnlinePayment(
  db: Db,
  input: { storeId: string; provider: PaymentProviderId; evidence: unknown; now?: Date },
): Promise<ConfirmPaymentResult> {
  const data = parse(confirmInput, input);
  const [store] = await db
    .select({ id: stores.id, tenantId: stores.tenantId, mode: stores.mode })
    .from(stores)
    .where(eq(stores.id, data.storeId))
    .limit(1);
  if (!store || store.mode !== "native") throw new DomainError("not_found", "Store not found.");

  const provider = getPaymentProvider(data.provider); // throws "unavailable" for the fake provider in production
  if (!provider.online) throw new DomainError("validation", "This payment method cannot be confirmed online.");
  const verified = await provider.verifyConfirmation(input.evidence);
  if (!verified) throw new DomainError("forbidden", "The payment confirmation could not be verified.");

  const now = input.now ?? new Date();
  const result = await db.transaction(async (tx): Promise<ConfirmPaymentResult | Rejection> => {
    const t = asDb(tx);
    const payWhere = and(
      eq(payments.tenantId, store.tenantId),
      eq(payments.storeId, store.id),
      eq(payments.provider, data.provider),
      eq(payments.providerReference, verified.providerReference),
    );
    // Lock order must match cancelOrderInTx (orders first, then payments), or the two can deadlock.
    const [peek] = await t.select({ orderId: payments.orderId }).from(payments).where(payWhere).limit(1);
    if (!peek) throw new DomainError("not_found", "Payment not found.");
    const [order] = await t
      .select()
      .from(orders)
      .where(and(eq(orders.tenantId, store.tenantId), eq(orders.storeId, store.id), eq(orders.id, peek.orderId)))
      .for("update")
      .limit(1);
    if (!order) throw new DomainError("not_found", "Order not found.");
    const [p] = await t.select().from(payments).where(payWhere).for("update").limit(1);
    if (!p) throw new DomainError("not_found", "Payment not found.");
    const scope = { tenantId: store.tenantId, storeId: store.id, orderId: order.id };

    const reject = async (reason: Rejection["rejected"]): Promise<Rejection> => {
      await appendOrderEvent(t, scope, {
        type: "payment_rejected",
        paymentFrom: p.status,
        actor: { type: "system" },
        note: reason === "mismatch" ? "Confirmation did not match the order amount or number." : `Confirmation arrived while payment was ${p.status}.`,
      });
      await auditOrder(t, scope, { type: "system" }, "payment.confirmation_rejected", order.id, {
        orderNumber: order.orderNumber,
        reason,
        paymentStatus: p.status,
      });
      return { rejected: reason };
    };

    if (verified.orderNumber !== order.orderNumber || verified.amountMinor !== p.amountMinor || verified.currency !== p.currency) {
      return reject("mismatch");
    }
    if (p.status === verified.outcome) return { outcome: "already_processed", order, payment: p };
    // Real money can arrive after the order was cancelled (by the merchant, or by the unpaid-order expiry).
    // Record it truthfully as paid, NEVER reopen the order (its stock was already released), and flag it
    // as needing attention so the merchant refunds or contacts the buyer.
    const expired = order.cancelReason === PAYMENT_EXPIRED_REASON;
    if (verified.outcome === "paid" && p.status === "cancelled" && order.status === "cancelled") {
      const [late] = await t
        .update(payments)
        .set({ status: "paid", confirmedAt: now, updatedAt: now })
        .where(and(eq(payments.tenantId, store.tenantId), eq(payments.storeId, store.id), eq(payments.id, p.id)))
        .returning();
      const [lateOrder] = await t
        .update(orders)
        .set({ paymentStatus: "paid", attentionReason: expired ? "paid_after_expiry" : "paid_after_cancel", updatedAt: now })
        .where(and(eq(orders.tenantId, store.tenantId), eq(orders.storeId, store.id), eq(orders.id, order.id)))
        .returning();
      await appendOrderEvent(t, scope, {
        type: "payment_changed",
        paymentFrom: "cancelled",
        paymentTo: "paid",
        actor: { type: "system" },
        note: expired
          ? "Payment arrived after the payment window closed and the order was cancelled. The order was not reopened. Refund it or contact the customer."
          : "Payment received after the order was cancelled. Refund it to the customer.",
      });
      await auditOrder(t, scope, { type: "system" }, expired ? "payment.paid_after_expiry" : "payment.paid_after_cancel", order.id, { orderNumber: order.orderNumber });
      return { outcome: "paid", order: lateOrder!, payment: late! };
    }
    if (!canTransition(paymentTransitions, p.status, verified.outcome)) return reject("invalid_transition");

    const [payment] = await t
      .update(payments)
      .set({
        status: verified.outcome,
        confirmedAt: verified.outcome === "paid" ? now : null,
        failureReason: verified.outcome === "failed" ? "Provider reported the payment as failed." : null,
        updatedAt: now,
      })
      .where(and(eq(payments.tenantId, store.tenantId), eq(payments.storeId, store.id), eq(payments.id, p.id)))
      .returning();
    const [updated] = await t
      .update(orders)
      .set({ paymentStatus: verified.outcome, updatedAt: now })
      .where(and(eq(orders.tenantId, store.tenantId), eq(orders.storeId, store.id), eq(orders.id, order.id)))
      .returning();
    await appendOrderEvent(t, scope, {
      type: "payment_changed",
      paymentFrom: p.status,
      paymentTo: verified.outcome,
      actor: { type: "system" },
    });
    await auditOrder(t, scope, { type: "system" }, `payment.${verified.outcome}`, order.id, { orderNumber: order.orderNumber });

    if (verified.outcome === "paid") {
      await emitOrderEvent(t, updated!, "payment_completed", now);
      return { outcome: "paid", order: updated!, payment: payment! };
    }
    // A failed online payment must not hold stock: cancel the unfulfilled order and give stock back.
    const cancelled = order.status === "placed" ? await cancelOrderInTx(t, scope, { type: "system" }, "Online payment failed", now) : null;
    return { outcome: "failed", order: cancelled ?? updated!, payment: payment! };
  });

  if ("rejected" in result) {
    if (result.rejected === "mismatch") {
      throw new DomainError("validation", "The payment confirmation does not match this order, so it was not applied.");
    }
    throw new DomainError("invalid_transition", "This payment can no longer change to the confirmed state.");
  }
  return result;
}
