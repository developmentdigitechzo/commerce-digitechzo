/**
 * Assistant persistence: one running conversation per user per workspace, its messages and pending
 * confirmations. Every query filters by tenant AND user from the server-resolved context; a conversation
 * or confirmation id belonging to anyone else behaves exactly like one that does not exist.
 */
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { AssistantCard, AssistantMessageView, ConfirmationCard, PendingView, StepView, TurnStatus } from "@/lib/assistant-types";
import type { Db } from "@/server/db/factory";
import { assistantConversations, assistantMessages, assistantPendingActions, type AssistantConversation, type AssistantMessage, type AssistantPendingAction } from "@/server/db/schema";
import { DomainError } from "@/server/modules/errors";
import type { TenantContext } from "@/server/tenancy/permissions";

export const HISTORY_LIMIT = 60;
export const PENDING_TTL_MS = 10 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export interface StoredResult {
  steps?: StepView[];
  cards?: AssistantCard[];
  suggestions?: string[];
  pending?: { id: string; expiresAt: string; card: ConfirmationCard };
  notice?: string;
}

const owner = (ctx: TenantContext) => and(eq(assistantConversations.tenantId, ctx.tenantId), eq(assistantConversations.userId, ctx.userId));

export async function latestConversation(db: Db, ctx: TenantContext): Promise<AssistantConversation | null> {
  const [row] = await db.select().from(assistantConversations).where(owner(ctx)).orderBy(desc(assistantConversations.updatedAt)).limit(1);
  return row ?? null;
}

export async function getConversation(db: Db, ctx: TenantContext, id: string): Promise<AssistantConversation> {
  if (!isUuid(id)) throw new DomainError("not_found", "Conversation not found.");
  const [row] = await db
    .select()
    .from(assistantConversations)
    .where(and(owner(ctx), eq(assistantConversations.id, id)))
    .limit(1);
  if (!row) throw new DomainError("not_found", "Conversation not found.");
  return row;
}

export async function openConversation(db: Db, ctx: TenantContext, id: string | null | undefined, storeId: string | null): Promise<AssistantConversation> {
  if (id) return getConversation(db, ctx, id);
  const latest = await latestConversation(db, ctx);
  if (latest) return latest;
  const [row] = await db.insert(assistantConversations).values({ tenantId: ctx.tenantId, userId: ctx.userId, storeId }).returning();
  // Two first messages sent at once both insert. Keep the OLDEST conversation of this user and drop ours, so a double
  // submit lands in one conversation (and the message id de-duplication then works).
  const [oldest] = await db
    .select()
    .from(assistantConversations)
    .where(owner(ctx))
    .orderBy(assistantConversations.createdAt, assistantConversations.id)
    .limit(1);
  if (oldest && oldest.id !== row!.id) {
    await db.delete(assistantConversations).where(and(owner(ctx), eq(assistantConversations.id, row!.id)));
    return oldest;
  }
  return row!;
}

/** Whether the merchant has not written anything after this message: only then may its turn save the conversation memory. */
export async function isLatestUserMessage(db: Db, ctx: TenantContext, conversationId: string, messageId: string): Promise<boolean> {
  const [last] = await db
    .select({ id: assistantMessages.id })
    .from(assistantMessages)
    .where(and(eq(assistantMessages.tenantId, ctx.tenantId), eq(assistantMessages.conversationId, conversationId), eq(assistantMessages.role, "user")))
    .orderBy(desc(assistantMessages.createdAt), desc(assistantMessages.id))
    .limit(1);
  return last?.id === messageId;
}

/**
 * True when the assistant's answer to the newest answered message was a confirmation request (so a bare "yes" refers
 * to it). Ordered by the message answered, so a slow reply to an older message does not hide a newer question.
 */
export async function lastAssistantAskedToConfirm(db: Db, ctx: TenantContext, conversationId: string): Promise<boolean> {
  const asked = alias(assistantMessages, "asked");
  const [last] = await db
    .select({ status: assistantMessages.status })
    .from(assistantMessages)
    .leftJoin(asked, and(eq(asked.tenantId, assistantMessages.tenantId), eq(asked.id, assistantMessages.replyTo)))
    .where(and(eq(assistantMessages.tenantId, ctx.tenantId), eq(assistantMessages.conversationId, conversationId), eq(assistantMessages.role, "assistant")))
    .orderBy(desc(sql`coalesce(${asked.createdAt}, ${assistantMessages.createdAt})`), desc(assistantMessages.createdAt), desc(assistantMessages.id))
    .limit(1);
  return last?.status === "needs_confirmation";
}

export async function saveConversationState(db: Db, ctx: TenantContext, id: string, state: Record<string, unknown>, storeId?: string | null): Promise<void> {
  await db
    .update(assistantConversations)
    .set({ state, updatedAt: new Date(), ...(storeId !== undefined ? { storeId } : {}) })
    .where(and(owner(ctx), eq(assistantConversations.id, id)));
}

/** Inserts the merchant's message once. A re-send with the same client id returns the stored row instead. */
export async function addUserMessage(db: Db, ctx: TenantContext, conversationId: string, text: string, clientMessageId: string | null): Promise<{ row: AssistantMessage; duplicate: boolean }> {
  const inserted = await db
    .insert(assistantMessages)
    .values({ tenantId: ctx.tenantId, conversationId, userId: ctx.userId, role: "user", text, clientMessageId })
    .onConflictDoNothing()
    .returning();
  if (inserted[0]) return { row: inserted[0], duplicate: false };
  const [existing] = await db
    .select()
    .from(assistantMessages)
    .where(and(eq(assistantMessages.tenantId, ctx.tenantId), eq(assistantMessages.conversationId, conversationId), eq(assistantMessages.clientMessageId, clientMessageId!)))
    .limit(1);
  if (!existing) throw new DomainError("conflict", "That message could not be saved. Please send it again.");
  return { row: existing, duplicate: true };
}

export async function findReply(db: Db, ctx: TenantContext, conversationId: string, userMessageId: string): Promise<AssistantMessage | null> {
  const [row] = await db
    .select()
    .from(assistantMessages)
    .where(and(eq(assistantMessages.tenantId, ctx.tenantId), eq(assistantMessages.conversationId, conversationId), eq(assistantMessages.replyTo, userMessageId)))
    .limit(1);
  return row ?? null;
}

export async function addAssistantMessage(
  db: Db,
  ctx: TenantContext,
  conversationId: string,
  m: { text: string; status: TurnStatus; toolName?: string | null; result: StoredResult; replyTo: string | null },
): Promise<AssistantMessage> {
  const inserted = await db
    .insert(assistantMessages)
    .values({ tenantId: ctx.tenantId, conversationId, userId: ctx.userId, role: "assistant", text: m.text, status: m.status, toolName: m.toolName ?? null, result: m.result as Record<string, unknown>, replyTo: m.replyTo })
    .onConflictDoNothing()
    .returning();
  if (inserted[0]) return inserted[0];
  const existing = m.replyTo ? await findReply(db, ctx, conversationId, m.replyTo) : null;
  if (!existing) throw new DomainError("conflict", "The reply could not be saved.");
  return existing;
}

/** The merchant's own earlier messages (never assistant text), oldest first. */
export async function recentUserTexts(db: Db, ctx: TenantContext, conversationId: string, beforeId: string, limit = 4): Promise<string[]> {
  const rows = await db
    .select({ id: assistantMessages.id, text: assistantMessages.text })
    .from(assistantMessages)
    .where(and(eq(assistantMessages.tenantId, ctx.tenantId), eq(assistantMessages.conversationId, conversationId), eq(assistantMessages.role, "user"), gt(assistantMessages.createdAt, new Date(Date.now() - 30 * 60 * 1000))))
    .orderBy(desc(assistantMessages.createdAt))
    .limit(limit + 1);
  return rows
    .filter((r) => r.id !== beforeId)
    .slice(0, limit)
    .reverse()
    .map((r) => r.text.slice(0, 300));
}

/* ------------------------------------------------------------ pending confirmations */

export async function createPending(
  db: Db,
  ctx: TenantContext,
  p: { conversationId: string; storeId: string | null; actionName: string; input: Record<string, unknown>; card: ConfirmationCard; now: Date },
): Promise<AssistantPendingAction> {
  // One live confirmation per conversation: a newer question replaces an older unanswered one.
  await db
    .update(assistantPendingActions)
    .set({ status: "cancelled", consumedAt: p.now })
    .where(and(eq(assistantPendingActions.tenantId, ctx.tenantId), eq(assistantPendingActions.userId, ctx.userId), eq(assistantPendingActions.conversationId, p.conversationId), eq(assistantPendingActions.status, "pending")));
  const [row] = await db
    .insert(assistantPendingActions)
    .values({
      tenantId: ctx.tenantId,
      conversationId: p.conversationId,
      userId: ctx.userId,
      storeId: p.storeId,
      actionName: p.actionName,
      input: p.input,
      card: p.card as unknown as Record<string, unknown>,
      expiresAt: new Date(p.now.getTime() + PENDING_TTL_MS),
    })
    .returning();
  return row!;
}

const mine = (ctx: TenantContext, id: string) => and(eq(assistantPendingActions.id, id), eq(assistantPendingActions.tenantId, ctx.tenantId), eq(assistantPendingActions.userId, ctx.userId));

/**
 * Atomically takes a pending action for execution. Succeeds at most ONCE, only for the same user, tenant
 * and conversation, and only before it expires.
 */
export async function claimPending(db: Db, ctx: TenantContext, id: string, conversationId: string, now: Date): Promise<AssistantPendingAction | null> {
  if (!isUuid(id)) return null;
  const [row] = await db
    .update(assistantPendingActions)
    .set({ status: "executing", consumedAt: now })
    .where(and(mine(ctx, id), eq(assistantPendingActions.conversationId, conversationId), eq(assistantPendingActions.status, "pending"), gt(assistantPendingActions.expiresAt, now)))
    .returning();
  return row ?? null;
}

export async function cancelPending(db: Db, ctx: TenantContext, id: string, conversationId: string, now: Date): Promise<boolean> {
  if (!isUuid(id)) return false;
  const rows = await db
    .update(assistantPendingActions)
    .set({ status: "cancelled", consumedAt: now })
    .where(and(mine(ctx, id), eq(assistantPendingActions.conversationId, conversationId), eq(assistantPendingActions.status, "pending")))
    .returning({ id: assistantPendingActions.id });
  return rows.length > 0;
}

export async function finishPending(db: Db, ctx: TenantContext, id: string, status: "executed" | "failed"): Promise<void> {
  await db.update(assistantPendingActions).set({ status }).where(and(mine(ctx, id), eq(assistantPendingActions.status, "executing")));
}

/** Puts a claimed confirmation back to "pending" (the person was refused for lack of permission; someone allowed may still confirm). */
export async function reopenPending(db: Db, ctx: TenantContext, id: string): Promise<void> {
  await db.update(assistantPendingActions).set({ status: "pending" }).where(and(mine(ctx, id), eq(assistantPendingActions.status, "executing")));
}

/** Why a confirmation cannot be used (for an honest message). Null = it does not exist for this user. */
export async function pendingState(db: Db, ctx: TenantContext, id: string, now: Date): Promise<string | null> {
  if (!isUuid(id)) return null;
  const [row] = await db.select({ status: assistantPendingActions.status, expiresAt: assistantPendingActions.expiresAt }).from(assistantPendingActions).where(mine(ctx, id)).limit(1);
  if (!row) return null;
  return row.status === "pending" && row.expiresAt <= now ? "expired" : row.status;
}

export async function livePending(db: Db, ctx: TenantContext, conversationId: string, now: Date): Promise<AssistantPendingAction[]> {
  return db
    .select()
    .from(assistantPendingActions)
    .where(
      and(
        eq(assistantPendingActions.tenantId, ctx.tenantId),
        eq(assistantPendingActions.userId, ctx.userId),
        eq(assistantPendingActions.conversationId, conversationId),
        eq(assistantPendingActions.status, "pending"),
        gt(assistantPendingActions.expiresAt, now),
      ),
    );
}

/* ------------------------------------------------------------ views */

export function toView(row: AssistantMessage, pendingStates: Map<string, string> = new Map()): AssistantMessageView {
  if (row.role === "user") return { id: row.id, role: "user", text: row.text, createdAt: row.createdAt.toISOString() };
  const r = (row.result ?? {}) as StoredResult;
  const pending: PendingView | undefined = r.pending ? { ...r.pending, state: pendingStates.get(r.pending.id) ?? "pending" } : undefined;
  return {
    id: row.id,
    role: "assistant",
    text: row.text,
    createdAt: row.createdAt.toISOString(),
    status: (row.status as TurnStatus | null) ?? "info",
    steps: r.steps,
    cards: r.cards,
    suggestions: r.suggestions,
    notice: r.notice,
    pending,
  };
}

/** The last N messages of the user's conversation, oldest first, with confirmation states as they are NOW. */
export async function loadHistory(db: Db, ctx: TenantContext, now = new Date()): Promise<{ conversationId: string | null; messages: AssistantMessageView[] }> {
  const conv = await latestConversation(db, ctx);
  if (!conv) return { conversationId: null, messages: [] };
  const rows = await db
    .select()
    .from(assistantMessages)
    .where(and(eq(assistantMessages.tenantId, ctx.tenantId), eq(assistantMessages.conversationId, conv.id)))
    .orderBy(desc(assistantMessages.createdAt), desc(sql`${assistantMessages.role} = 'assistant'`))
    .limit(HISTORY_LIMIT);
  rows.reverse();
  const ids = rows.map((r) => ((r.result ?? {}) as StoredResult).pending?.id).filter((x): x is string => Boolean(x));
  const states = new Map<string, string>();
  if (ids.length > 0) {
    const ps = await db
      .select({ id: assistantPendingActions.id, status: assistantPendingActions.status, expiresAt: assistantPendingActions.expiresAt })
      .from(assistantPendingActions)
      .where(and(eq(assistantPendingActions.tenantId, ctx.tenantId), eq(assistantPendingActions.userId, ctx.userId), inArray(assistantPendingActions.id, ids)));
    for (const p of ps) states.set(p.id, p.status === "pending" && p.expiresAt <= now ? "expired" : p.status);
  }
  return { conversationId: conv.id, messages: rows.map((r) => toView(r, states)) };
}
