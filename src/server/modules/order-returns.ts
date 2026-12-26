/**
 * Returns, exchanges and the refunds that follow them.
 *
 * States (state-machines.ts): requested -> approved | rejected; approved -> received; received -> refunded | exchanged.
 * Buyer: requestReturnByToken (from the private order link, inside the store's return window).
 * Merchant: createReturnForOrder, listReturns, decideReturn, receiveReturn (restock or write off per item),
 *   refundReturn (needs orders.refund), completeExchange.
 *
 * The refund amount is computed from the stored order lines (price, coupon share, tax) with
 * lineRefundMinor, never from the current catalogue, and is capped at what was paid and not yet refunded.
 * Restocking goes through the stock ledger with an idempotency key per returned line, so it happens once.
 */
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { orderItems, orderReturnItems, orderReturns, orders, storeCommerceSettings, type Order, type OrderItem, type OrderReturn, type OrderReturnItem, type ReturnStatus } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { applyStockDelta } from "./catalogue";
import { DomainError } from "./errors";
import { findOrderByAccessToken } from "./order-access";
import { appendOrderEvent, asDb, assertUuid, auditOrder, merchantNativeStore, parse, type Actor } from "./order-core";
import { recordRefundInTx } from "./order-refunds";
import { lineRefundMinor } from "./pricing-engine";
import { assertTransition, returnTransitions } from "./state-machines";

export const RETURN_LIMITS = { maxPerOrder: 20, listPage: 100 } as const;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const text = (min: number, max: number, msg: string) => z.string().trim().min(min, msg).max(max, `Use ${max} characters at most.`).refine((v) => !CONTROL.test(v), "Remove special control characters.");

const returnInput = z.object({
  items: z
    .array(z.object({ orderItemId: z.uuid("Invalid item."), quantity: z.number().int("Use a whole number.").min(1, "Quantity must be at least 1.").max(1000) }))
    .min(1, "Choose at least one item to return.")
    .max(30),
  reason: text(3, 500, "Tell the store why you are returning this."),
  resolution: z.enum(["refund", "exchange"], { error: "Choose refund or exchange." }),
  idempotencyKey: z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/),
});
export type ReturnInput = z.input<typeof returnInput>;

export interface ReturnWithItems extends OrderReturn {
  items: (OrderReturnItem & { productName: string; variantTitle: string })[];
}

type Scope = { tenantId: string; storeId: string };

async function attachItems(db: Db, scope: Scope, rows: OrderReturn[]): Promise<ReturnWithItems[]> {
  if (rows.length === 0) return [];
  const items = await db
    .select({ ri: orderReturnItems, productName: orderItems.productName, variantTitle: orderItems.variantTitle })
    .from(orderReturnItems)
    .innerJoin(orderItems, and(eq(orderItems.tenantId, orderReturnItems.tenantId), eq(orderItems.storeId, orderReturnItems.storeId), eq(orderItems.id, orderReturnItems.orderItemId)))
    .where(and(eq(orderReturnItems.tenantId, scope.tenantId), eq(orderReturnItems.storeId, scope.storeId), inArray(orderReturnItems.returnId, rows.map((r) => r.id))))
    .orderBy(asc(orderReturnItems.createdAt), asc(orderReturnItems.id));
  return rows.map((r) => ({ ...r, items: items.filter((i) => i.ri.returnId === r.id).map((i) => ({ ...i.ri, productName: i.productName, variantTitle: i.variantTitle })) }));
}

export async function listReturnsForOrder(db: Db, scope: Scope & { orderId: string }): Promise<ReturnWithItems[]> {
  const rows = await db
    .select()
    .from(orderReturns)
    .where(and(eq(orderReturns.tenantId, scope.tenantId), eq(orderReturns.storeId, scope.storeId), eq(orderReturns.orderId, scope.orderId)))
    .orderBy(asc(orderReturns.createdAt))
    .limit(RETURN_LIMITS.maxPerOrder);
  return attachItems(db, scope, rows);
}

/** Units of each order line already tied up in a return that was not rejected. */
async function claimedByItem(db: Db, scope: Scope & { orderId: string }, onlyStatus?: ReturnStatus): Promise<Map<string, number>> {
  const rows = await db
    .select({ orderItemId: orderReturnItems.orderItemId, n: sql<number>`coalesce(sum(${orderReturnItems.quantity}), 0)::int` })
    .from(orderReturnItems)
    .innerJoin(orderReturns, and(eq(orderReturns.tenantId, orderReturnItems.tenantId), eq(orderReturns.storeId, orderReturnItems.storeId), eq(orderReturns.id, orderReturnItems.returnId)))
    .where(
      and(
        eq(orderReturns.tenantId, scope.tenantId),
        eq(orderReturns.storeId, scope.storeId),
        eq(orderReturns.orderId, scope.orderId),
        onlyStatus ? eq(orderReturns.status, onlyStatus) : ne(orderReturns.status, "rejected"),
      ),
    )
    .groupBy(orderReturnItems.orderItemId);
  return new Map(rows.map((r) => [r.orderItemId, Number(r.n)]));
}

export interface ReturnEligibility {
  /** Null = the store does not take return requests online. */
  windowDays: number | null;
  /** Last moment a request is accepted. Null until the order is delivered or when returns are off. */
  until: Date | null;
  canRequest: boolean;
  /** Why not, in plain words. Null when a request is possible. */
  reason: string | null;
  items: { orderItemId: string; productName: string; variantTitle: string; returnableQuantity: number }[];
}

/** Pure window rule: delivered, returns offered, and still inside the window. */
export function returnWindow(order: Pick<Order, "status" | "deliveredAt">, windowDays: number | null, now: Date): { until: Date | null; open: boolean; reason: string | null } {
  if (windowDays === null) return { until: null, open: false, reason: "This store does not take return requests online. Contact the store." };
  if (order.status !== "delivered" || !order.deliveredAt) return { until: null, open: false, reason: "A return can be requested after the order is delivered." };
  const until = new Date(order.deliveredAt.getTime() + windowDays * 86_400_000);
  if (now.getTime() > until.getTime()) return { until, open: false, reason: `The ${windowDays}-day return window for this order has closed.` };
  return { until, open: true, reason: null };
}

export async function returnEligibility(db: Db, order: Order, items: OrderItem[], now = new Date()): Promise<ReturnEligibility> {
  const scope = { tenantId: order.tenantId, storeId: order.storeId, orderId: order.id };
  const [s] = await db
    .select({ days: storeCommerceSettings.returnWindowDays })
    .from(storeCommerceSettings)
    .where(and(eq(storeCommerceSettings.tenantId, order.tenantId), eq(storeCommerceSettings.storeId, order.storeId)))
    .limit(1);
  const windowDays = s?.days ?? null;
  const w = returnWindow(order, windowDays, now);
  const claimed = await claimedByItem(db, scope);
  const list = items.map((i) => ({ orderItemId: i.id, productName: i.productName, variantTitle: i.variantTitle, returnableQuantity: Math.max(0, i.quantity - (claimed.get(i.id) ?? 0)) }));
  const anything = list.some((i) => i.returnableQuantity > 0);
  if (order.paymentStatus === "refunded") return { windowDays, until: w.until, canRequest: false, reason: "This order was fully refunded.", items: list };
  return { windowDays, until: w.until, canRequest: w.open && anything, reason: w.open ? (anything ? null : "Every item of this order is already part of a return.") : w.reason, items: list };
}

async function createReturn(db: Db, order: Order, input: ReturnInput, by: { actor: Actor; requestedBy: "buyer" | "user"; enforceWindow: boolean }): Promise<ReturnWithItems> {
  const data = parse(returnInput, input);
  const scope = { tenantId: order.tenantId, storeId: order.storeId, orderId: order.id };
  const merged = new Map<string, number>();
  for (const i of data.items) merged.set(i.orderItemId, (merged.get(i.orderItemId) ?? 0) + i.quantity);
  const created = await db.transaction(async (tx) => {
    const t = asDb(tx);
    // The order row lock serialises concurrent requests, so the same unit can never be returned twice.
    const [locked] = await t.select().from(orders).where(and(eq(orders.tenantId, scope.tenantId), eq(orders.storeId, scope.storeId), eq(orders.id, order.id))).for("update").limit(1);
    if (!locked) throw new DomainError("not_found", "Order not found.");
    const [prior] = await t.select().from(orderReturns).where(and(eq(orderReturns.tenantId, scope.tenantId), eq(orderReturns.storeId, scope.storeId), eq(orderReturns.idempotencyKey, data.idempotencyKey))).limit(1);
    if (prior) {
      if (prior.orderId !== order.id) throw new DomainError("conflict", "This request was already used for another order.");
      return prior;
    }
    if (by.enforceWindow) {
      if (locked.paymentStatus === "refunded") throw new DomainError("conflict", "This order was fully refunded.");
      const [s] = await t.select({ days: storeCommerceSettings.returnWindowDays }).from(storeCommerceSettings).where(and(eq(storeCommerceSettings.tenantId, scope.tenantId), eq(storeCommerceSettings.storeId, scope.storeId))).limit(1);
      const w = returnWindow(locked, s?.days ?? null, new Date());
      if (!w.open) throw new DomainError("conflict", w.reason ?? "A return cannot be requested for this order.");
    } else if (locked.status !== "shipped" && locked.status !== "delivered") {
      throw new DomainError("conflict", "A return can be recorded once the order has shipped.");
    }
    const [{ n } = { n: 0 }] = await t.select({ n: sql<number>`count(*)::int` }).from(orderReturns).where(and(eq(orderReturns.tenantId, scope.tenantId), eq(orderReturns.storeId, scope.storeId), eq(orderReturns.orderId, order.id)));
    if (n >= RETURN_LIMITS.maxPerOrder) throw new DomainError("limit_reached", "This order already has the maximum number of return requests.");
    const items = await t.select().from(orderItems).where(and(eq(orderItems.tenantId, scope.tenantId), eq(orderItems.storeId, scope.storeId), eq(orderItems.orderId, order.id)));
    const byId = new Map(items.map((i) => [i.id, i]));
    const claimed = await claimedByItem(t, scope);
    for (const [itemId, qty] of merged) {
      const item = byId.get(itemId);
      // An item id from another order (or another store) is just "not part of this order".
      if (!item) throw new DomainError("validation", "One of the chosen items is not part of this order.", { items: "Choose items from this order." });
      const left = item.quantity - (claimed.get(itemId) ?? 0);
      if (qty > left) {
        const msg = left > 0 ? `Only ${left} of "${item.productName}" can still be returned.` : `"${item.productName}" is already part of a return.`;
        throw new DomainError("validation", msg, { items: msg });
      }
    }
    const [row] = await t
      .insert(orderReturns)
      .values({ tenantId: scope.tenantId, storeId: scope.storeId, orderId: order.id, status: "requested", resolution: data.resolution, reason: data.reason, requestedBy: by.requestedBy, idempotencyKey: data.idempotencyKey })
      .returning();
    await t.insert(orderReturnItems).values([...merged].map(([orderItemId, quantity]) => ({ tenantId: scope.tenantId, storeId: scope.storeId, returnId: row!.id, orderItemId, quantity })));
    await appendOrderEvent(t, scope, { type: "return_updated", actor: by.actor, note: `Return requested (${data.resolution}).` });
    await auditOrder(t, scope, by.actor, "return.requested", order.id, { orderNumber: order.orderNumber, returnId: row!.id, resolution: data.resolution, lines: merged.size, units: [...merged.values()].reduce((a, b) => a + b, 0) });
    return row!;
  });
  return (await attachItems(db, scope, [created]))[0]!;
}

/** Buyer request from the private order link. The token is the proof; the store's return window is enforced. */
export async function requestReturnByToken(db: Db, storeId: string, token: string, input: ReturnInput): Promise<ReturnWithItems> {
  const order = await findOrderByAccessToken(db, storeId, token);
  return createReturn(db, order, input, { actor: { type: "buyer" }, requestedBy: "buyer", enforceWindow: true });
}

/** Request from a signed-in buyer. The caller (buyer-account) has already proved the order is theirs. */
export async function requestReturnForOwnOrder(db: Db, order: Order, input: ReturnInput): Promise<ReturnWithItems> {
  return createReturn(db, order, input, { actor: { type: "buyer" }, requestedBy: "buyer", enforceWindow: true });
}

async function merchantOrder(db: Db, ctx: TenantContext, storeId: string, orderId: string): Promise<Order> {
  assertUuid(orderId, "Order");
  const [o] = await db.select().from(orders).where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.id, orderId))).limit(1);
  if (!o) throw new DomainError("not_found", "Order not found.");
  return o;
}

/** Staff record a return for a customer (phone, counter). The window is the merchant's call here, so it is not enforced. */
export async function createReturnForOrder(db: Db, ctx: TenantContext, storeId: string, orderId: string, input: ReturnInput): Promise<ReturnWithItems> {
  authorize(ctx, "returns.manage");
  await merchantNativeStore(db, ctx, storeId);
  const order = await merchantOrder(db, ctx, storeId, orderId);
  return createReturn(db, order, input, { actor: { type: "user", id: ctx.userId }, requestedBy: "user", enforceWindow: false });
}

export interface ReturnListRow extends ReturnWithItems {
  orderNumber: number;
}

export async function listReturns(db: Db, ctx: TenantContext, storeId: string, filter: { status?: ReturnStatus | "all"; limit?: number } = {}): Promise<ReturnListRow[]> {
  authorize(ctx, "orders.read");
  await merchantNativeStore(db, ctx, storeId);
  const status = z.enum(["requested", "approved", "rejected", "received", "refunded", "exchanged", "all"]).default("all").parse(filter.status ?? "all");
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 50), 1), RETURN_LIMITS.listPage);
  const rows = await db
    .select({ r: orderReturns, orderNumber: orders.orderNumber })
    .from(orderReturns)
    .innerJoin(orders, and(eq(orders.tenantId, orderReturns.tenantId), eq(orders.storeId, orderReturns.storeId), eq(orders.id, orderReturns.orderId)))
    .where(and(eq(orderReturns.tenantId, ctx.tenantId), eq(orderReturns.storeId, storeId), status === "all" ? undefined : eq(orderReturns.status, status)))
    .orderBy(desc(orderReturns.createdAt))
    .limit(limit);
  const withItems = await attachItems(db, { tenantId: ctx.tenantId, storeId }, rows.map((x) => x.r));
  return withItems.map((r, i) => ({ ...r, orderNumber: rows[i]!.orderNumber }));
}

async function loadReturn(db: Db, ctx: TenantContext, storeId: string, returnId: string): Promise<OrderReturn> {
  assertUuid(returnId, "Return");
  const [r] = await db.select().from(orderReturns).where(and(eq(orderReturns.tenantId, ctx.tenantId), eq(orderReturns.storeId, storeId), eq(orderReturns.id, returnId))).limit(1);
  if (!r) throw new DomainError("not_found", "Return not found.");
  return r;
}

/** Conditional status flip: the WHERE on the current status makes concurrent or repeated calls safe. */
async function moveReturn(t: Db, r: OrderReturn, to: ReturnStatus, set: Partial<typeof orderReturns.$inferInsert>, now: Date): Promise<OrderReturn> {
  assertTransition(returnTransitions, r.status as ReturnStatus, to, "Return");
  const [row] = await t
    .update(orderReturns)
    .set({ ...set, status: to, updatedAt: now })
    .where(and(eq(orderReturns.tenantId, r.tenantId), eq(orderReturns.storeId, r.storeId), eq(orderReturns.id, r.id), eq(orderReturns.status, r.status)))
    .returning();
  if (!row) throw new DomainError("conflict", "This return changed while you were updating it. Refresh and try again.");
  return row;
}

const noteInput = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), text(1, 500, "Write a note.").optional());

export async function decideReturn(db: Db, ctx: TenantContext, storeId: string, returnId: string, decision: "approved" | "rejected", note?: string): Promise<OrderReturn> {
  authorize(ctx, "returns.manage");
  await merchantNativeStore(db, ctx, storeId);
  const r = await loadReturn(db, ctx, storeId, returnId);
  const to = parse(z.enum(["approved", "rejected"]), decision);
  const merchantNote = parse(noteInput, note);
  if (to === "rejected" && !merchantNote) throw new DomainError("validation", "Tell the customer why the return is rejected.", { note: "Write a short reason. The customer sees it." });
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const row = await moveReturn(t, r, to, { merchantNote: merchantNote ?? r.merchantNote, decidedAt: now, ...(to === "rejected" ? { closedAt: now } : {}) }, now);
    const scope = { tenantId: ctx.tenantId, storeId, orderId: r.orderId };
    await appendOrderEvent(t, scope, { type: "return_updated", actor: { type: "user", id: ctx.userId }, note: `Return ${to}.` });
    await auditOrder(t, scope, { type: "user", id: ctx.userId }, `return.${to}`, r.orderId, { returnId: r.id });
    return row;
  });
}

const receiveInput = z.array(z.object({ returnItemId: z.uuid(), action: z.enum(["restock", "write_off"], { error: "Choose restock or write off for every item." }) })).min(1).max(30);

/**
 * Goods are back. For every returned line the merchant decides: restock (sellable again) or write off
 * (damaged). Both are written to the stock ledger with idempotency keys: restock = +qty "returned";
 * write off = +qty "returned" then -qty "damaged", so the ledger shows the goods came back and were scrapped.
 * Lines whose variant never tracked stock only record the decision.
 */
export async function receiveReturn(db: Db, ctx: TenantContext, storeId: string, returnId: string, decisions: { returnItemId: string; action: "restock" | "write_off" }[]): Promise<OrderReturn> {
  authorize(ctx, "returns.manage");
  await merchantNativeStore(db, ctx, storeId);
  const r = await loadReturn(db, ctx, storeId, returnId);
  const data = parse(receiveInput, decisions);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const row = await moveReturn(t, r, "received", { receivedAt: now }, now);
    const lines = await t
      .select({ ri: orderReturnItems, item: orderItems })
      .from(orderReturnItems)
      .innerJoin(orderItems, and(eq(orderItems.tenantId, orderReturnItems.tenantId), eq(orderItems.storeId, orderReturnItems.storeId), eq(orderItems.id, orderReturnItems.orderItemId)))
      .where(and(eq(orderReturnItems.tenantId, ctx.tenantId), eq(orderReturnItems.storeId, storeId), eq(orderReturnItems.returnId, r.id)))
      .orderBy(asc(orderItems.variantId));
    const chosen = new Map(data.map((d) => [d.returnItemId, d.action]));
    let restocked = 0;
    let writtenOff = 0;
    for (const { ri, item } of lines) {
      const action = chosen.get(ri.id);
      if (!action) throw new DomainError("validation", "Choose restock or write off for every returned item.", { decisions: "Every item needs a decision." });
      await t.update(orderReturnItems).set({ restockAction: action }).where(and(eq(orderReturnItems.tenantId, ctx.tenantId), eq(orderReturnItems.storeId, storeId), eq(orderReturnItems.id, ri.id)));
      if (action === "restock") restocked += ri.quantity;
      else writtenOff += ri.quantity;
      if (!item.stockDecremented) continue;
      const base = { tenantId: ctx.tenantId, storeId, variantId: item.variantId, actorType: "user" as const, actorId: ctx.userId };
      await applyStockDelta(t, { ...base, delta: ri.quantity, reason: "returned", note: `Return received (order item ${item.variantSku})`, idempotencyKey: `return-in:${ri.id}` });
      if (action === "write_off") {
        await applyStockDelta(t, { ...base, delta: -ri.quantity, reason: "damaged", note: "Returned goods written off", idempotencyKey: `return-writeoff:${ri.id}` });
      }
    }
    const scope = { tenantId: ctx.tenantId, storeId, orderId: r.orderId };
    await appendOrderEvent(t, scope, { type: "return_updated", actor: { type: "user", id: ctx.userId }, note: "Returned goods received." });
    await auditOrder(t, scope, { type: "user", id: ctx.userId }, "return.received", r.orderId, { returnId: r.id, restockedUnits: restocked, writtenOffUnits: writtenOff });
    return row;
  });
}

/**
 * What a return is worth, from the stored order lines only. Units of the same line refunded by earlier
 * returns are counted first (cumulative rounding), so partial returns add up exactly to what was paid.
 */
export async function returnRefundAmount(db: Db, r: Pick<OrderReturn, "id" | "tenantId" | "storeId" | "orderId">): Promise<{ computedMinor: number; refundableMinor: number; order: Order }> {
  const scope = { tenantId: r.tenantId, storeId: r.storeId, orderId: r.orderId };
  const [order] = await db.select().from(orders).where(and(eq(orders.tenantId, r.tenantId), eq(orders.storeId, r.storeId), eq(orders.id, r.orderId))).limit(1);
  if (!order) throw new DomainError("not_found", "Order not found.");
  const lines = await db
    .select({ ri: orderReturnItems, item: orderItems })
    .from(orderReturnItems)
    .innerJoin(orderItems, and(eq(orderItems.tenantId, orderReturnItems.tenantId), eq(orderItems.storeId, orderReturnItems.storeId), eq(orderItems.id, orderReturnItems.orderItemId)))
    .where(and(eq(orderReturnItems.tenantId, r.tenantId), eq(orderReturnItems.storeId, r.storeId), eq(orderReturnItems.returnId, r.id)));
  const already = await claimedByItem(db, scope, "refunded");
  const computedMinor = lines.reduce((s, { ri, item }) => s + lineRefundMinor(item, order.taxInclusive, already.get(item.id) ?? 0, ri.quantity), 0);
  const paid = order.paymentStatus === "paid" ? order.totalMinor - order.refundedMinor : 0;
  return { computedMinor, refundableMinor: Math.min(computedMinor, paid), order };
}

/**
 * Closes a received return with a refund for the returned goods (delivery charges are not included).
 * Needs both returns.manage and orders.refund. The amount is computed on the server; the browser sends none.
 */
export async function refundReturn(db: Db, ctx: TenantContext, storeId: string, returnId: string): Promise<{ ret: OrderReturn; refundMinor: number }> {
  authorize(ctx, "returns.manage");
  authorize(ctx, "orders.refund");
  await merchantNativeStore(db, ctx, storeId);
  const r = await loadReturn(db, ctx, storeId, returnId);
  if (r.status === "refunded") return { ret: r, refundMinor: r.refundMinor };
  assertTransition(returnTransitions, r.status as ReturnStatus, "refunded", "Return");
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const scope = { tenantId: ctx.tenantId, storeId, orderId: r.orderId };
    // Lock the order first (same order as recordRefundInTx) so two refunds cannot both read the same remainder.
    await t.select({ id: orders.id }).from(orders).where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.id, r.orderId))).for("update");
    const { computedMinor, refundableMinor, order } = await returnRefundAmount(t, r);
    if (order.paymentStatus !== "paid") {
      throw new DomainError("conflict", order.paymentStatus === "refunded" ? "This order is already fully refunded. Close the return as an exchange instead." : "This order is not recorded as paid, so there is nothing to refund. Record the payment first, or close the return as an exchange.");
    }
    if (refundableMinor <= 0) throw new DomainError("conflict", "Nothing is left to refund for this order.");
    await recordRefundInTx(t, scope, { type: "user", id: ctx.userId }, { amountMinor: refundableMinor, idempotencyKey: `return:${r.id}`, returnId: r.id, note: refundableMinor < computedMinor ? "Capped at the amount still paid." : null, now });
    const ret = await moveReturn(t, r, "refunded", { refundMinor: refundableMinor, closedAt: now }, now);
    await appendOrderEvent(t, scope, { type: "return_updated", actor: { type: "user", id: ctx.userId }, note: "Return closed with a refund." });
    await auditOrder(t, scope, { type: "user", id: ctx.userId }, "return.refunded", r.orderId, { returnId: r.id, refundMinor: refundableMinor, computedMinor });
    return { ret, refundMinor: refundableMinor };
  });
}

/** Closes a received return as an exchange. The replacement itself is sent as a normal (staff-entered) order. */
export async function completeExchange(db: Db, ctx: TenantContext, storeId: string, returnId: string, note?: string): Promise<OrderReturn> {
  authorize(ctx, "returns.manage");
  await merchantNativeStore(db, ctx, storeId);
  const r = await loadReturn(db, ctx, storeId, returnId);
  const merchantNote = parse(noteInput, note);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const row = await moveReturn(t, r, "exchanged", { merchantNote: merchantNote ?? r.merchantNote, closedAt: now }, now);
    const scope = { tenantId: ctx.tenantId, storeId, orderId: r.orderId };
    await appendOrderEvent(t, scope, { type: "return_updated", actor: { type: "user", id: ctx.userId }, note: "Return closed as an exchange." });
    await auditOrder(t, scope, { type: "user", id: ctx.userId }, "return.exchanged", r.orderId, { returnId: r.id });
    return row;
  });
}
