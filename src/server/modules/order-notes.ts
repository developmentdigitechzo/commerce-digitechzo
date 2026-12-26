/** Internal staff notes and tags on an order. Never shown to the buyer. */
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { orderNotes, orders, type Order, type OrderNote } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { DomainError } from "./errors";
import { assertUuid, auditOrder, merchantNativeStore, parse } from "./order-core";

export const NOTE_LIMITS = { maxNotesPerOrder: 100, maxTags: 10, maxTagLength: 24 } as const;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const noteInput = z.object({
  body: z.string().trim().min(1, "Write a note.").max(1000, "Use 1000 characters at most.").refine((v) => !CONTROL.test(v), "Remove special control characters."),
});
const tagsInput = z
  .array(z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9 _-]{0,23}$/, `A tag is 1 to ${NOTE_LIMITS.maxTagLength} letters, numbers, spaces, - or _.`))
  .max(NOTE_LIMITS.maxTags, `Use at most ${NOTE_LIMITS.maxTags} tags.`)
  .transform((v) => [...new Set(v)].sort());

async function orderRow(db: Db, ctx: TenantContext, storeId: string, orderId: string): Promise<Order> {
  assertUuid(orderId, "Order");
  const [o] = await db.select().from(orders).where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.id, orderId))).limit(1);
  if (!o) throw new DomainError("not_found", "Order not found.");
  return o;
}

export async function listOrderNotes(db: Db, scope: { tenantId: string; storeId: string; orderId: string }): Promise<OrderNote[]> {
  return db
    .select()
    .from(orderNotes)
    .where(and(eq(orderNotes.tenantId, scope.tenantId), eq(orderNotes.storeId, scope.storeId), eq(orderNotes.orderId, scope.orderId)))
    .orderBy(asc(orderNotes.createdAt))
    .limit(NOTE_LIMITS.maxNotesPerOrder);
}

export async function addOrderNote(db: Db, ctx: TenantContext, storeId: string, orderId: string, input: { body: string }): Promise<OrderNote> {
  authorize(ctx, "orders.write");
  await merchantNativeStore(db, ctx, storeId);
  const order = await orderRow(db, ctx, storeId, orderId);
  const { body } = parse(noteInput, input);
  const scope = { tenantId: ctx.tenantId, storeId, orderId: order.id };
  if ((await listOrderNotes(db, scope)).length >= NOTE_LIMITS.maxNotesPerOrder) throw new DomainError("limit_reached", `An order can have at most ${NOTE_LIMITS.maxNotesPerOrder} notes.`);
  const [row] = await db.insert(orderNotes).values({ ...scope, body, authorUserId: ctx.userId }).returning();
  // The note text may hold personal details, so the audit entry records only that a note was added.
  await auditOrder(db, scope, { type: "user", id: ctx.userId }, "order.note_added", order.id, { orderNumber: order.orderNumber });
  return row!;
}

/** Replaces the order's tags. */
export async function setOrderTags(db: Db, ctx: TenantContext, storeId: string, orderId: string, tags: string[]): Promise<Order> {
  authorize(ctx, "orders.write");
  await merchantNativeStore(db, ctx, storeId);
  const order = await orderRow(db, ctx, storeId, orderId);
  const clean = parse(tagsInput, tags);
  const [row] = await db
    .update(orders)
    .set({ tags: clean, updatedAt: new Date() })
    .where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.id, order.id)))
    .returning();
  await auditOrder(db, { tenantId: ctx.tenantId, storeId }, { type: "user", id: ctx.userId }, "order.tags_changed", order.id, { orderNumber: order.orderNumber, tags: clean });
  return row!;
}
