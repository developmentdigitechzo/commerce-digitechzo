/**
 * Unified operations tables (counter billing, stock audit, day closing). See docs/UNIFIED_OPS.md.
 *
 * A counter sale is a normal `orders` row (source = "counter", payment_method = "counter") so stock, invoices,
 * returns, refunds and reports stay ONE system. `counter_sales` only holds what an order cannot: how the staff
 * member recorded the money (cash / card at counter / UPI at counter), the bill key and void details.
 * Every table carries tenant_id + store_id with the composite FK (tenant_id, store_id) -> stores.
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { stores } from "./schema";
import { variants } from "./schema-catalogue";
import { orders } from "./schema-orders";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export const COUNTER_TENDERS = ["cash", "card", "upi"] as const;
export type CounterTender = (typeof COUNTER_TENDERS)[number];

/** How the money for a counter bill was RECEIVED, as recorded by staff. No payment provider is involved. */
export const counterSales = pgTable(
  "counter_sales",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    orderId: uuid("order_id").notNull(),
    /** Client-made bill key (idempotency): the same key never creates a second bill. */
    billKey: text("bill_key").notNull(),
    tender: text("tender").notNull(),
    /** Cash handed over by the customer (cash only); equals the total for card and UPI. */
    tenderedMinor: integer("tendered_minor").notNull(),
    changeMinor: integer("change_minor").notNull().default(0),
    /** Store-local calendar date of the sale (YYYY-MM-DD), the day it belongs to when closing. */
    businessDate: text("business_date").notNull(),
    soldByUserId: text("sold_by_user_id").notNull(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedByUserId: text("voided_by_user_id"),
    voidReason: text("void_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "counter_sales_store_fk"),
    foreignKey({ name: "counter_sales_order_fk", columns: [t.tenantId, t.storeId, t.orderId], foreignColumns: [orders.tenantId, orders.storeId, orders.id] }).onDelete("cascade"),
    unique("counter_sales_order_key").on(t.storeId, t.orderId),
    unique("counter_sales_bill_key").on(t.storeId, t.billKey),
    check("counter_sales_tender", sql`${t.tender} in ('cash', 'card', 'upi')`),
    check("counter_sales_amounts", sql`${t.tenderedMinor} >= 0 and ${t.changeMinor} >= 0`),
    index("counter_sales_day_idx").on(t.tenantId, t.storeId, t.businessDate),
  ],
);

export const STOCK_AUDIT_STATUSES = ["draft", "counting", "reviewed", "applied", "cancelled"] as const;
export type StockAuditStatus = (typeof STOCK_AUDIT_STATUSES)[number];
/** Hard bound on lines in one audit (bounded work, rule 10). */
export const STOCK_AUDIT_MAX_LINES = 2000;

export const stockAudits = pgTable(
  "stock_audits",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    status: text("status").notNull().default("draft"),
    title: text("title").notNull(),
    createdByUserId: text("created_by_user_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    appliedByUserId: text("applied_by_user_id"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "stock_audits_store_fk"),
    unique("stock_audits_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    check("stock_audits_status", sql`${t.status} in ('draft', 'counting', 'reviewed', 'applied', 'cancelled')`),
    index("stock_audits_store_idx").on(t.tenantId, t.storeId, t.createdAt),
    uniqueIndex("stock_audits_one_open_key").on(t.storeId).where(sql`${t.status} in ('draft', 'counting', 'reviewed')`),
  ],
);

export const stockAuditLines = pgTable(
  "stock_audit_lines",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    auditId: uuid("audit_id").notNull(),
    variantId: uuid("variant_id").notNull(),
    /** Snapshots so the report stays readable if the catalogue changes later. */
    sku: text("sku").notNull(),
    label: text("label").notNull(),
    /** On-hand when counting started; refreshed once at review time (that is the figure the variance uses). */
    systemQty: integer("system_qty").notNull(),
    /** Null until staff enter a count. Uncounted lines are never changed by applying. */
    countedQty: integer("counted_qty"),
    appliedDelta: integer("applied_delta"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "stock_audit_lines_store_fk"),
    foreignKey({ name: "stock_audit_lines_audit_fk", columns: [t.tenantId, t.storeId, t.auditId], foreignColumns: [stockAudits.tenantId, stockAudits.storeId, stockAudits.id] }).onDelete("cascade"),
    foreignKey({ name: "stock_audit_lines_variant_fk", columns: [t.tenantId, t.storeId, t.variantId], foreignColumns: [variants.tenantId, variants.storeId, variants.id] }),
    unique("stock_audit_lines_audit_variant_key").on(t.auditId, t.variantId),
    check("stock_audit_lines_qty", sql`${t.systemQty} >= -1000000 and (${t.countedQty} is null or ${t.countedQty} between 0 and 1000000)`),
    index("stock_audit_lines_audit_idx").on(t.tenantId, t.storeId, t.auditId),
  ],
);

export interface DayCloseSummary {
  currency: string;
  /** Sales grouped by how the money was received. Counter methods are staff-recorded. */
  counter: { cash: SaleBucket; card: SaleBucket; upi: SaleBucket };
  online: { paid: SaleBucket; payOnDelivery: SaleBucket };
  salesMinor: number;
  discountMinor: number;
  taxMinor: number;
  refundsMinor: number;
  refundCount: number;
  /** Refunds on counter bills paid in cash (comes out of the till). */
  cashRefundsMinor: number;
  voidedCounterBills: number;
}
export interface SaleBucket {
  count: number;
  totalMinor: number;
}

export const DAY_CLOSE_STATUSES = ["closed", "reopened"] as const;

export const dayClosings = pgTable(
  "day_closings",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** Store-local date YYYY-MM-DD. One row per store per date. */
    businessDate: text("business_date").notNull(),
    status: text("status").notNull().default("closed"),
    /** Incremented on every re-close after an owner reopened the day. */
    revision: integer("revision").notNull().default(1),
    summary: jsonb("summary").$type<DayCloseSummary>().notNull(),
    expectedCashMinor: integer("expected_cash_minor").notNull(),
    countedCashMinor: integer("counted_cash_minor").notNull(),
    /** counted - expected (negative = cash short). */
    varianceMinor: integer("variance_minor").notNull(),
    note: text("note"),
    closedByUserId: text("closed_by_user_id").notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }).notNull(),
    reopenedByUserId: text("reopened_by_user_id"),
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    reopenReason: text("reopen_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "day_closings_store_fk"),
    unique("day_closings_store_date_key").on(t.storeId, t.businessDate),
    check("day_closings_status", sql`${t.status} in ('closed', 'reopened')`),
    check("day_closings_date", sql`${t.businessDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
    check("day_closings_counted", sql`${t.countedCashMinor} >= 0`),
  ],
);

export type CounterSale = typeof counterSales.$inferSelect;
export type StockAudit = typeof stockAudits.$inferSelect;
export type StockAuditLine = typeof stockAuditLines.$inferSelect;
export type DayClosing = typeof dayClosings.$inferSelect;
