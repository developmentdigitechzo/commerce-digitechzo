/**
 * automation module tables. Import shared helpers/tables from "./schema".
 *
 * Every table is tenant + store scoped through the composite key (tenant_id, store_id) so a row
 * can never point at another tenant's store. Jobs live in the shared `operations` table
 * (kind = "automation.run"); `automation_runs` is the merchant-visible record of each run.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
// NOTE: schema.ts re-exports this file, so only reference its tables lazily (inside callbacks);
// anything evaluated at import time (e.g. pgEnum) must be declared here, not imported.
import { events, operations, stores } from "./schema";

export const automationStatusEnum = pgEnum("automation_status", ["draft", "active", "paused"]);
/** Same vocabulary as operation_status (Visibility spec §13); declared here to avoid an import cycle. */
export const automationRunStatusEnum = pgEnum("automation_run_status", [
  "queued",
  "in_progress",
  "waiting_external",
  "completed",
  "partially_completed",
  "failed",
  "needs_attention",
  "paused",
  "cancelled",
]);
export const consentStatusEnum = pgEnum("consent_status", ["granted", "revoked"]);

export const automations = pgTable(
  "automations",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    name: text("name").notNull(),
    status: automationStatusEnum("status").notNull().default("draft"),
    /** Bumped on every definition change; runs snapshot the definition they were created with. */
    definitionVersion: integer("definition_version").notNull().default(1),
    definition: jsonb("definition").notNull(),
    createdByUserId: uuid("created_by_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete(
      "cascade",
    ),
    unique("automations_tenant_id_id_key").on(t.tenantId, t.id),
    index("automations_store_status_idx").on(t.tenantId, t.storeId, t.status),
  ],
);

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    automationId: uuid("automation_id").notNull(),
    /** The ingested event row (events.id) that matched. (automation_id, event_row_id) is unique. */
    eventRowId: uuid("event_row_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** The queue job executing this run. */
    operationId: uuid("operation_id")
      .notNull()
      .references(() => operations.id, { onDelete: "cascade" }),
    /** Per cart/customer workflow key (Blueprint 7.3); unique per automation when set. */
    runKey: text("run_key"),
    /** Same state vocabulary as operations; mirrors the job row. */
    status: automationRunStatusEnum("status").notNull().default("queued"),
    definitionVersion: integer("definition_version").notNull(),
    definitionSnapshot: jsonb("definition_snapshot").notNull(),
    /** Index of the next step to execute. */
    stepIndex: integer("step_index").notNull().default(0),
    /** When the next step is due (delay / retry backoff). */
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    stopReason: text("stop_reason"),
    /** Why a queued run is waiting beyond its plain delay (e.g. "quiet_hours"); null when not deferred. */
    waitingReason: text("waiting_reason"),
    lastError: text("last_error"),
    stepLog: jsonb("step_log").notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete(
      "cascade",
    ),
    foreignKey({ columns: [t.tenantId, t.automationId], foreignColumns: [automations.tenantId, automations.id] }).onDelete(
      "cascade",
    ),
    unique("automation_runs_automation_event_key").on(t.automationId, t.eventRowId),
    unique("automation_runs_automation_run_key").on(t.automationId, t.runKey),
    unique("automation_runs_operation_key").on(t.operationId),
    index("automation_runs_store_idx").on(t.tenantId, t.storeId, t.createdAt),
  ],
);

/** Internal "record_task" action output. One row per (run, step) so retries never duplicate. */
export const automationTasks = pgTable(
  "automation_tasks",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    runId: uuid("run_id")
      .notNull()
      .references(() => automationRuns.id, { onDelete: "cascade" }),
    stepIndex: integer("step_index").notNull(),
    title: text("title").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete(
      "cascade",
    ),
    unique("automation_tasks_run_step_key").on(t.runId, t.stepIndex),
  ],
);

/**
 * Consent history. APPEND-ONLY: a change of mind is a new row; the current status is the row with
 * the highest seq for (store, contact, channel, purpose). Rows are never updated or deleted by code.
 */
export const consentRecords = pgTable(
  "consent_records",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** Normalised contact (lower-cased email / digits-only phone). */
    contact: text("contact").notNull(),
    channel: text("channel").notNull(), // email | whatsapp | sms
    purpose: text("purpose").notNull().default("marketing"),
    status: consentStatusEnum("status").notNull(),
    /** Where the consent came from, e.g. "checkout_form", "merchant_import", "customer_reply_stop". */
    source: text("source").notNull(),
    recordedByUserId: uuid("recorded_by_user_id"),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete(
      "cascade",
    ),
    index("consent_lookup_idx").on(t.tenantId, t.storeId, t.contact, t.channel, t.purpose, t.seq),
  ],
);

/**
 * Platform-level worker heartbeat (NOT tenant data, so no tenant_id): one row, key "automation".
 * Written by the worker tick; read to show "last worker activity" truthfully (null = never ran).
 */
export const workerState = pgTable("worker_state", {
  key: text("key").primaryKey(),
  lastTickStartedAt: timestamp("last_tick_started_at", { withTimezone: true }),
  lastTickFinishedAt: timestamp("last_tick_finished_at", { withTimezone: true }),
  lastTickSummary: jsonb("last_tick_summary"),
  /** Atomically claimed before each stale-store reconcile so two workers never both run it. */
  lastReconcileAt: timestamp("last_reconcile_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * TEST outbox: where the development/test sender writes "sent" messages. Nothing here was delivered
 * to anyone. The recipient is stored masked only. Idempotent per (store, key), like a real provider.
 */
export const testOutboxMessages = pgTable(
  "test_outbox_messages",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    channel: text("channel").notNull(),
    recipientMasked: text("recipient_masked").notNull(),
    template: text("template").notNull(),
    purpose: text("purpose").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete(
      "cascade",
    ),
    unique("test_outbox_store_key").on(t.tenantId, t.storeId, t.idempotencyKey),
  ],
);

export type Automation = typeof automations.$inferSelect;
export type AutomationRun = typeof automationRuns.$inferSelect;
export type ConsentRecord = typeof consentRecords.$inferSelect;
