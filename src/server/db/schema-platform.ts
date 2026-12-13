/**
 * Platform super-admin identity (DigiTechzo team only). NOT tenant users: these tables share nothing with
 * `users` / `sessions`, so a merchant login can never become a platform login or the other way round.
 *
 * - `platform_admins`: one row per staff member. No default rows, no public sign-up (scripts/create-platform-admin.ts).
 * - `platform_admin_sessions`: `id` is sha256(token); the raw token only lives in the staff member's cookie.
 * - `platform_audit_logs`: names only, never payloads or secrets. `target_tenant_id` has no FK so the trail
 *   outlives a tenant.
 */
import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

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

export const platformAuditLogs = pgTable(
  "platform_audit_logs",
  {
    id: id(),
    /** Null when no admin matched (failed sign-in for an unknown email). */
    adminId: uuid("admin_id"),
    action: text("action").notNull(),
    targetTenantId: uuid("target_tenant_id"),
    /** Failed sign-in only: first 16 hex chars of sha256(email), never the password or the email itself. */
    subject: text("subject"),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("platform_audit_created_idx").on(t.createdAt), index("platform_audit_admin_idx").on(t.adminId, t.createdAt)],
);

export type PlatformAdmin = typeof platformAdmins.$inferSelect;
