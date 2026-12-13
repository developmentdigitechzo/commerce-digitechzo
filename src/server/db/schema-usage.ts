/**
 * Tenant usage measurement (cost plan §5, Phase 2).
 *
 * `usage_counters` holds the current aggregated value per (tenant, store, metric, period).
 * `usage_records` is an optional append-only ledger for measurements that carry a window and a
 * source (storage scans, job runtime...). Its unique idempotency key makes retries safe: a replay
 * never double-counts. Event-intake counters skip the ledger on purpose (one row per event would
 * add database load); they are exact counters bumped in the same transaction as the event insert.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { stores } from "./schema";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);

export const usageAccuracyEnum = pgEnum("usage_accuracy", ["exact", "estimated", "reconciled"]);

export const usageCounters = pgTable(
  "usage_counters",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    metric: text("metric").notNull(),
    /** 'YYYY-MM-DD' (UTC day) for cumulative metrics, 'current' for gauges. */
    period: text("period").notNull(),
    quantity: bigint("quantity", { mode: "number" }).notNull().default(0),
    accuracy: usageAccuracyEnum("accuracy").notNull(),
    source: text("source").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "usage_counters_store_fk", columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade"),
    unique("usage_counters_key").on(t.tenantId, t.storeId, t.metric, t.period),
    check("usage_counters_non_negative", sql`${t.quantity} >= 0`),
  ],
);

export const usageRecords = pgTable(
  "usage_records",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    metric: text("metric").notNull(),
    quantity: bigint("quantity", { mode: "number" }).notNull(),
    unit: text("unit").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    windowEnd: timestamp("window_end", { withTimezone: true }).notNull(),
    source: text("source").notNull(),
    accuracy: usageAccuracyEnum("accuracy").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "usage_records_store_fk", columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade"),
    unique("usage_records_idem_key").on(t.tenantId, t.storeId, t.metric, t.idempotencyKey),
    index("usage_records_store_metric_idx").on(t.tenantId, t.storeId, t.metric, t.recordedAt),
    check("usage_records_window", sql`${t.windowEnd} >= ${t.windowStart}`),
  ],
);
