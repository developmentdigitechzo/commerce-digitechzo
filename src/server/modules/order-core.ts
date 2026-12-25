/**
 * Shared building blocks for the orders module: parsing, scoping, the append-only order history,
 * internal events for automation, and the one cancellation path (restock exactly once).
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import {
  events,
  orderEvents,
  orderItems,
  orders,
  payments,
  type Order,
  type Store,
} from "@/server/db/schema";
import { newTraceId } from "@/server/security/crypto";
import type { TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { applyAutomationsForEventSafely } from "./automation-intake";
import { applyStockDelta } from "./catalogue";
import { releaseDiscountForOrderInTx } from "./discount-release";
import { DomainError } from "./errors";
import { getStore } from "./stores";
import { zodFieldErrors } from "./validation";

export { MAX_LINE_QUANTITY, MAX_LINES, MAX_MINOR } from "./order-limits";

export const uuidSchema = z.uuid();

export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(r.error));
  return r.data;
}

export function assertUuid(id: string, what: string): void {
  if (!uuidSchema.safeParse(id).success) throw new DomainError("not_found", `${what} not found.`);
}

export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  for (let cur: unknown = e, i = 0; cur && typeof cur === "object" && i < 4; i++) {
    const err = cur as { code?: string; constraint?: string; constraint_name?: string; cause?: unknown };
    if (err.code === "23505") {
      const name = err.constraint ?? err.constraint_name;
      return !constraint || !name || name === constraint;
    }
    cur = err.cause;
  }
  return false;
}

export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Callers pass a transaction cast to Db, like the rest of the code base. */
export const asDb = (tx: unknown): Db => tx as Db;

/** Resolves the store inside the caller's tenant and ensures it is a native store. */
export async function merchantNativeStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") {
    throw new DomainError("validation", "Orders of a connected store are managed on the connected platform, not in DigiTechzo.");
  }
  return store;
}

export type Actor = { type: "user"; id: string } | { type: "system" } | { type: "buyer" };

export async function appendOrderEvent(
  tx: Db,
  o: { tenantId: string; storeId: string; orderId: string },
  e: {
    type: "placed" | "status_changed" | "payment_changed" | "cancelled" | "payment_rejected" | "refund_recorded" | "return_updated" | "invoice_issued" | "tracking_updated";
    fromStatus?: string | null;
    toStatus?: string | null;
    paymentFrom?: string | null;
    paymentTo?: string | null;
    actor: Actor;
    note?: string | null;
  },
): Promise<void> {
  await tx.insert(orderEvents).values({
    tenantId: o.tenantId,
    storeId: o.storeId,
    orderId: o.orderId,
    type: e.type,
    fromStatus: e.fromStatus ?? null,
    toStatus: e.toStatus ?? null,
    paymentFrom: e.paymentFrom ?? null,
    paymentTo: e.paymentTo ?? null,
    actorType: e.actor.type,
    actorId: e.actor.type === "user" ? e.actor.id : null,
    note: e.note ?? null,
  });
}

export const auditOrder = (
  tx: Db,
  o: { tenantId: string; storeId: string },
  actor: Actor,
  action: string,
  orderId: string,
  summary?: Record<string, unknown>,
) =>
  recordAudit(tx, {
    tenantId: o.tenantId,
    storeId: o.storeId,
    actorType: actor.type === "user" ? "user" : "system",
    actorId: actor.type === "user" ? actor.id : null,
    action,
    targetType: "order",
    targetId: orderId,
    // Never personal data: ids, numbers, amounts and states only.
    summary,
  });

type OrderEventName = "order_created" | "payment_completed" | "order_completed" | "order_cancelled";

/**
 * Internal event for the automation module (same shape as intake events, source "native_checkout").
 * Idempotent per (store, name, order); carries no personal data. Automation failures are isolated by a
 * savepoint and can never block the order write.
 */
export async function emitOrderEvent(
  tx: Db,
  order: Pick<Order, "id" | "tenantId" | "storeId" | "orderNumber" | "totalMinor" | "currency" | "paymentMethod">,
  name: OrderEventName,
  now: Date,
): Promise<void> {
  const payload = {
    subject: { order_id: order.id },
    data: {
      order_number: order.orderNumber,
      total_minor: order.totalMinor,
      currency: order.currency,
      payment_method: order.paymentMethod,
    },
  };
  const [row] = await tx
    .insert(events)
    .values({
      tenantId: order.tenantId,
      storeId: order.storeId,
      eventId: `${name}:${order.id}`,
      eventName: name,
      schemaVersion: 1,
      source: "native_checkout",
      occurredAt: now,
      receivedAt: now,
      payload,
      traceId: newTraceId(),
    })
    .onConflictDoNothing({ target: [events.storeId, events.eventId] })
    .returning({ id: events.id });
  if (!row) return;
  await applyAutomationsForEventSafely(tx, {
    tenantId: order.tenantId,
    storeId: order.storeId,
    eventRowId: row.id,
    eventName: name,
    occurredAt: now,
    payload,
    now,
  });
}

/** Reason stored when the unpaid-order expiry job cancels an order; the buyer page and merchant UI key off it. */
export const PAYMENT_EXPIRED_REASON = "Payment was not received in time, so the order was cancelled and its items returned to stock.";

const CANCELLABLE = ["placed", "confirmed", "packed"] as const;

/**
 * The only cancellation path. The conditional status flip is the guard: of any number of concurrent
 * or repeated calls exactly one matches, and only that one gives stock back (in the same transaction),
 * so restocking happens exactly once. Returns null when the order was not cancellable (already
 * cancelled, shipped, delivered or missing) and nothing was changed.
 */
export async function cancelOrderInTx(
  tx: Db,
  scope: { tenantId: string; storeId: string; orderId: string },
  actor: Actor,
  reason: string | null,
  now: Date,
  /** A counter sale is handed over at once (status "delivered"); only its void passes includeDelivered. */
  opts: { includeDelivered?: boolean } = {},
): Promise<Order | null> {
  const [row] = await tx
    .update(orders)
    .set({
      status: "cancelled",
      cancelledAt: now,
      cancelReason: reason,
      restockedAt: now,
      // An unpaid order is cancelled with its payment; a paid one stays "paid" until a refund is recorded.
      paymentStatus: sql`case when ${orders.paymentStatus} in ('pay_on_delivery', 'awaiting_payment') then 'cancelled'::payment_status else ${orders.paymentStatus} end`,
      updatedAt: now,
    })
    .where(
      and(
        eq(orders.tenantId, scope.tenantId),
        eq(orders.storeId, scope.storeId),
        eq(orders.id, scope.orderId),
        inArray(orders.status, opts.includeDelivered ? [...CANCELLABLE, "delivered" as const] : [...CANCELLABLE]),
      ),
    )
    .returning();
  if (!row) return null;

  const items = await tx
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.tenantId, scope.tenantId), eq(orderItems.storeId, scope.storeId), eq(orderItems.orderId, row.id)))
    .orderBy(asc(orderItems.variantId));
  for (const it of items) {
    if (!it.stockDecremented) continue;
    await applyStockDelta(tx, {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      variantId: it.variantId,
      delta: it.quantity,
      reason: "returned",
      note: `Order #${row.orderNumber} cancelled`,
      // Belt and braces next to the conditional status flip: the ledger itself refuses a second release.
      idempotencyKey: `order-restock:${row.id}:${it.variantId}`,
      actorType: actor.type === "user" ? "user" : "system",
      actorId: actor.type === "user" ? actor.id : null,
    });
  }
  // The order's coupon use goes back to the code (exactly once: guarded inside).
  await releaseDiscountForOrderInTx(tx, scope, now);
  await tx
    .update(payments)
    .set({ status: "cancelled", updatedAt: now })
    .where(
      and(
        eq(payments.tenantId, scope.tenantId),
        eq(payments.storeId, scope.storeId),
        eq(payments.orderId, row.id),
        inArray(payments.status, ["pay_on_delivery", "awaiting_payment"]),
      ),
    );
  await appendOrderEvent(tx, scope, {
    type: "cancelled",
    toStatus: "cancelled",
    paymentTo: row.paymentStatus,
    actor,
    note: reason,
  });
  await auditOrder(tx, scope, actor, "order.cancelled", row.id, {
    orderNumber: row.orderNumber,
    restockedLines: items.filter((i) => i.stockDecremented).length,
  });
  await emitOrderEvent(tx, row, "order_cancelled", now);
  return row;
}

