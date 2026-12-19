/**
 * Merchant account lifecycle tables: transactional email outbox, one-time account tokens
 * (password reset, email verification) and team invitations.
 *
 * Secrets: only sha256 hashes of one-time tokens are stored. The outbox keeps the rendered-message
 * variables only until the message reaches a final state (see email-outbox.ts: scrubbing).
 */
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { tenants, users, type Role } from "./schema";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** queued -> sent | failed | needs_attention. "queued" also covers "waiting for a retry" and "no provider yet". */
export const EMAIL_STATUSES = ["queued", "sent", "failed", "needs_attention"] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: id(),
    /** Null for account-level mail (password reset, verification) that belongs to a person, not a workspace. */
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    /** Caller-namespaced key; a second enqueue with the same key returns the existing row. */
    idempotencyKey: text("idempotency_key").notNull(),
    templateId: text("template_id").notNull(),
    toEmail: text("to_email").notNull(),
    /** Validated template variables. Secret variables are replaced by "[removed]" once the message is final. */
    variables: jsonb("variables").$type<Record<string, string>>().notNull().default({}),
    status: text("status").$type<EmailStatus>().notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    /** After this moment the message is no longer worth sending (the link inside has expired). */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Machine-readable, safe: never a provider response body. */
    lastError: text("last_error"),
    provider: text("provider"),
    providerMessageId: text("provider_message_id"),
    /** Written ONLY by the fake provider (development / demo): the rendered text so a developer can open the link. */
    devPreview: text("dev_preview"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("email_outbox_idem_key").on(t.idempotencyKey),
    index("email_outbox_claim_idx").on(t.status, t.nextAttemptAt),
    index("email_outbox_to_idx").on(t.toEmail, t.createdAt),
    index("email_outbox_tenant_idx").on(t.tenantId, t.createdAt),
    check("email_outbox_status_chk", sql`${t.status} in ('queued','sent','failed','needs_attention')`),
    check("email_outbox_attempts_chk", sql`${t.attempts} >= 0 and ${t.attempts} <= ${t.maxAttempts}`),
  ],
);

export type AuthTokenPurpose = "password_reset" | "email_verify";

/** One-time tokens for a person (not tenant-owned). `token_hash` = sha256(raw token); the raw token is only in the email. */
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").$type<AuthTokenPurpose>().notNull(),
    tokenHash: text("token_hash").notNull(),
    /** The address the token was sent to; verification only counts while it still equals the user's email. */
    email: text("email").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Set when used OR superseded by a newer token. */
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("auth_tokens_hash_key").on(t.tokenHash),
    index("auth_tokens_user_idx").on(t.userId, t.purpose, t.createdAt),
    check("auth_tokens_purpose_chk", sql`${t.purpose} in ('password_reset','email_verify')`),
  ],
);

export type InvitationStatus = "pending" | "accepted" | "revoked";

export const teamInvitations = pgTable(
  "team_invitations",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Lower-cased. */
    email: text("email").notNull(),
    /** Text (not the member_role enum) so this file never reads schema.ts values while that file is still loading. */
    role: text("role").$type<Role>().notNull(),
    tokenHash: text("token_hash").notNull(),
    status: text("status").$type<InvitationStatus>().notNull().default("pending"),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    resendCount: integer("resend_count").notNull().default(0),
    /** Latest outbox row for this invitation (delivery status shown to the inviter). */
    emailOutboxId: uuid("email_outbox_id").references(() => emailOutbox.id, { onDelete: "set null" }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedByUserId: uuid("accepted_by_user_id").references(() => users.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("team_invitations_hash_key").on(t.tokenHash),
    /** One open invitation per address per workspace. */
    uniqueIndex("team_invitations_one_pending").on(t.tenantId, t.email).where(sql`${t.status} = 'pending'`),
    index("team_invitations_tenant_idx").on(t.tenantId, t.createdAt),
    check("team_invitations_role_chk", sql`${t.role} in ('owner','admin','manager','staff','analyst')`),
    check("team_invitations_status_chk", sql`${t.status} in ('pending','accepted','revoked')`),
  ],
);
