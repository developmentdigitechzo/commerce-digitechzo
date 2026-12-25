/**
 * "Chat Everything" assistant: conversations, messages, pending confirmations and the
 * per-tenant AI provider setting ("bring your own key").
 * Every table carries tenant_id (+ user_id where a person owns the row). Store-scoped rows reference the
 * store through the composite FK (tenant_id, store_id) -> stores(tenant_id, id); store_id is null when no
 * store exists yet (for example while a merchant is creating the first store by chat).
 * No audio is ever stored: voice notes are transcribed in the browser and only the text arrives here.
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, foreignKey, index, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { stores, tenants, users } from "./schema";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export const assistantConversations = pgTable(
  "assistant_conversations",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    storeId: uuid("store_id"),
    /** Slot-filling memory between turns (action name + partial input). Never ids, never secrets. */
    state: jsonb("state").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "assistant_conversations_store_fk"),
    unique("assistant_conversations_tenant_id_id_key").on(t.tenantId, t.id),
    index("assistant_conversations_owner_idx").on(t.tenantId, t.userId, t.updatedAt),
  ],
);

export const assistantMessages = pgTable(
  "assistant_messages",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    conversationId: uuid("conversation_id").notNull(),
    userId: uuid("user_id").notNull(),
    /** user | assistant */
    role: text("role").notNull(),
    text: text("text").notNull(),
    /** Assistant rows: done | needs_confirmation | failed | not_permitted | not_available | clarify | info | cancelled. Null for user rows. */
    status: text("status"),
    /** First action the turn ran or proposed (for quick filtering); full detail is in `result`. */
    toolName: text("tool_name"),
    /** Assistant rows: { steps, cards, suggestions, pending, notice }. */
    result: jsonb("result").$type<Record<string, unknown>>(),
    /** User rows: browser-generated id, so a re-sent message is answered from the stored turn and never runs twice. */
    clientMessageId: text("client_message_id"),
    /** Assistant rows: the user message this answers. */
    replyTo: uuid("reply_to"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "assistant_messages_conversation_fk",
      columns: [t.tenantId, t.conversationId],
      foreignColumns: [assistantConversations.tenantId, assistantConversations.id],
    }).onDelete("cascade"),
    unique("assistant_messages_client_id_key").on(t.conversationId, t.clientMessageId),
    unique("assistant_messages_reply_key").on(t.conversationId, t.replyTo),
    index("assistant_messages_conversation_idx").on(t.tenantId, t.conversationId, t.createdAt),
  ],
);

export const assistantPendingActions = pgTable(
  "assistant_pending_actions",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    conversationId: uuid("conversation_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    storeId: uuid("store_id"),
    actionName: text("action_name").notNull(),
    /** Validated action input, exactly as it will be executed. */
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    /** Confirmation card shown to the merchant: { title, lines, target }. */
    card: jsonb("card").$type<Record<string, unknown>>().notNull(),
    /** pending | executing | executed | failed | cancelled | expired */
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "assistant_pending_conversation_fk",
      columns: [t.tenantId, t.conversationId],
      foreignColumns: [assistantConversations.tenantId, assistantConversations.id],
    }).onDelete("cascade"),
    storeFk(t, "assistant_pending_store_fk"),
    index("assistant_pending_owner_idx").on(t.tenantId, t.userId, t.conversationId, t.status),
  ],
);

/**
 * One row per tenant: the merchant's own AI provider ("bring your own key").
 * The API key is stored ONLY as AES-256-GCM ciphertext (src/server/security/secret-box.ts) plus its last
 * four characters for display. The key is never returned to a browser, logged or written to audit rows.
 */
export const assistantAiSettings = pgTable(
  "assistant_ai_settings",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** openai_compatible | anthropic | gemini */
    providerType: text("provider_type").notNull(),
    model: text("model").notNull(),
    /** Optional https base URL (openai_compatible); null = the provider's default. */
    baseUrl: text("base_url"),
    keyCiphertext: text("key_ciphertext").notNull(),
    keyLast4: text("key_last4").notNull(),
    /** works | invalid_key | model_not_found | rate_limited | network_blocked | failed; null = never tested. */
    lastTestResult: text("last_test_result"),
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
    updatedBy: uuid("updated_by"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("assistant_ai_settings_tenant_key").on(t.tenantId)],
);

export type AssistantConversation = typeof assistantConversations.$inferSelect;
export type AssistantMessage = typeof assistantMessages.$inferSelect;
export type AssistantPendingAction = typeof assistantPendingActions.$inferSelect;
export type AssistantAiSettings = typeof assistantAiSettings.$inferSelect;
