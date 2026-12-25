/**
 * Tenant limits (cost plan §5, Phase 3). One row = one limit the PLATFORM has chosen to configure for a
 * tenant. No row means "No limit set by platform": there are no default commercial values anywhere in code.
 * Merchants can only read this table; editing belongs to the platform side (a later phase).
 * Limits only WARN. They must never block checkout or core merchant operations (cost plan rule 11).
 */
import { sql } from "drizzle-orm";
import { bigint, check, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { tenants } from "./schema";

export const TENANT_LIMIT_KEYS = ["products", "staff_accounts", "stores", "events_monthly", "orders_monthly"] as const;
export type TenantLimitKey = (typeof TENANT_LIMIT_KEYS)[number];

export const tenantLimits = pgTable(
  "tenant_limits",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** One of TENANT_LIMIT_KEYS (a bounded vocabulary, checked below). */
    limitKey: text("limit_key").notNull(),
    limitValue: bigint("limit_value", { mode: "number" }).notNull(),
    /** Warn when usage reaches this percentage of the limit. Null = warn only when the limit is reached. */
    warnPct: integer("warn_pct"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("tenant_limits_key").on(t.tenantId, t.limitKey),
    check("tenant_limits_value", sql`${t.limitValue} >= 0`),
    check("tenant_limits_warn", sql`${t.warnPct} is null or (${t.warnPct} between 1 and 100)`),
    check("tenant_limits_key_chk", sql`${t.limitKey} in ('products','staff_accounts','stores','events_monthly','orders_monthly')`),
  ],
);

export type TenantLimit = typeof tenantLimits.$inferSelect;

/**
 * Platform ledger of every edit to `tenant_limits` (append-only). One row per changed limit: who, which tenant, the
 * old and new value (null = no limit), and the staff member's reason. No foreign keys, so the trail outlives a tenant
 * or an admin. Merchants never read this table (their Activity page shows a reason-free line from `audit_logs`).
 */
export const tenantLimitChanges = pgTable(
  "tenant_limit_changes",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    adminId: uuid("admin_id").notNull(),
    limitKey: text("limit_key").notNull(),
    oldValue: bigint("old_value", { mode: "number" }),
    newValue: bigint("new_value", { mode: "number" }),
    oldWarnPct: integer("old_warn_pct"),
    newWarnPct: integer("new_warn_pct"),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("tenant_limit_changes_tenant_idx").on(t.tenantId, t.createdAt),
    check("tenant_limit_changes_reason", sql`char_length(${t.reason}) between 1 and 500`),
  ],
);
