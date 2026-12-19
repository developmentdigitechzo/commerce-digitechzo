/**
 * Platform super-admin identity (DigiTechzo team only). NOT tenant users: these tables share nothing with
 * `users` / `sessions`, so a merchant login can never become a platform login or the other way round.
 *
 * - `platform_admins`: one row per staff member. No default rows, no public sign-up (scripts/create-platform-admin.ts).
 * - `platform_admin_sessions`: `id` is sha256(token); the raw token only lives in the staff member's cookie.
 * - `platform_admin_challenges`: short-lived second-step state after a correct password (BL-PLT-23). `id` is
 *   sha256(token); single use; `secret_enc` holds the not-yet-confirmed TOTP secret during enrolment (encrypted).
 * - `platform_admin_recovery_codes`: sha256 of each one-time recovery code, never the code.
 * - `platform_audit_logs`: names only, never payloads or secrets. `target_tenant_id` has no FK so the trail
 *   outlives a tenant.
 */
import { sql } from "drizzle-orm";
import { bigint, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);

export const platformAdmins = pgTable(
  "platform_admins",
  {
    id: id(),
    /** Stored lower-cased. */
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull().default("platform_support_readonly"),
    status: text("status").notNull().default("active"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    /** AES-256-GCM ciphertext of the base32 TOTP secret (src/server/platform/secret-box.ts). Null until enrolled. */
    totpSecretEnc: text("totp_secret_enc"),
    /** Set when the first code was confirmed. Sessions are refused for admins without it. */
    totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
    /** Highest 30-second step already accepted; a code for this step or an earlier one is refused (replay). */
    totpLastStep: bigint("totp_last_step", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("platform_admins_role_chk", sql`${t.role} in ('platform_owner','platform_support_readonly')`),
    check("platform_admins_status_chk", sql`${t.status} in ('active','disabled')`),
  ],
);

export const platformAdminSessions = pgTable(
  "platform_admin_sessions",
  {
    /** sha256(token). */
    id: text("id").primaryKey(),
    adminId: uuid("admin_id")
      .notNull()
      .references(() => platformAdmins.id, { onDelete: "cascade" }),
    /** Absolute expiry (8 hours after sign-in). Never extended. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("platform_admin_sessions_admin_idx").on(t.adminId), index("platform_admin_sessions_expires_idx").on(t.expiresAt)],
);

export const platformAdminChallenges = pgTable(
  "platform_admin_challenges",
  {
    /** sha256(token). The raw token lives only in the pending-sign-in cookie. */
    id: text("id").primaryKey(),
    adminId: uuid("admin_id")
      .notNull()
      .references(() => platformAdmins.id, { onDelete: "cascade" }),
    /** verify = enrolled admin must enter a code; enrol = set up two-step; enrolled = code confirmed, codes shown. */
    kind: text("kind").notNull(),
    /** Enrolment only: encrypted candidate secret, cleared once confirmed. */
    secretEnc: text("secret_enc"),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("platform_admin_challenges_kind_chk", sql`${t.kind} in ('verify','enrol','enrolled')`),
    index("platform_admin_challenges_admin_idx").on(t.adminId),
    index("platform_admin_challenges_expires_idx").on(t.expiresAt),
  ],
);

export const platformAdminRecoveryCodes = pgTable(
  "platform_admin_recovery_codes",
  {
    id: id(),
    adminId: uuid("admin_id")
      .notNull()
      .references(() => platformAdmins.id, { onDelete: "cascade" }),
    /** sha256 of the normalized 80-bit code. */
    codeHash: text("code_hash").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("platform_admin_recovery_codes_admin_hash_uq").on(t.adminId, t.codeHash)],
);

export const platformAuditLogs = pgTable(
  "platform_audit_logs",
  {
    id: id(),
    /** Null when no admin matched (failed sign-in for an unknown email). */
    adminId: uuid("admin_id"),
    action: text("action").notNull(),
    targetTenantId: uuid("target_tenant_id"),
    /**
     * Failed sign-in: first 16 hex chars of sha256(email), never the password or the email itself.
     * Two-step events: a short fixed reason name (e.g. `wrong_code`, `replay`), never a code or secret.
     */
    subject: text("subject"),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("platform_audit_created_idx").on(t.createdAt), index("platform_audit_admin_idx").on(t.adminId, t.createdAt)],
);

export type PlatformAdmin = typeof platformAdmins.$inferSelect;
