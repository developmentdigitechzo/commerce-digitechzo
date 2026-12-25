/**
 * DigiTechzo Commerce — database schema (PostgreSQL).
 *
 * Tenant isolation rules (see docs/ARCHITECTURE.md §4):
 *  - Every tenant-owned table carries `tenant_id`.
 *  - Store-owned tables reference stores through the composite key
 *    (tenant_id, store_id) so a row can never point at another tenant's store.
 *  - Application code only reaches these tables through tenant-scoped
 *    repositories that receive a server-resolved TenantContext.
 */
import { sql } from "drizzle-orm";
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  timestamp,
  jsonb,
  integer,
  boolean,
  primaryKey,
  unique,
  index,
  uniqueIndex,
  bigint,
  check,
  foreignKey,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

/* ----------------------------------------------------------------- enums */

export const roleEnum = pgEnum("member_role", ["owner", "admin", "manager", "staff", "analyst"]);
export const membershipStatusEnum = pgEnum("membership_status", ["active", "invited", "revoked"]);
export const tenantStatusEnum = pgEnum("tenant_status", ["active", "suspended", "closed"]);
export const storeModeEnum = pgEnum("store_mode", ["native", "connected"]);
export const storePlatformEnum = pgEnum("store_platform", ["native", "custom", "woocommerce", "shopify"]);
export const storeStatusEnum = pgEnum("store_status", [
  "draft",
  "pending_connection",
  "active",
  "paused",
  "archived",
]);
export const integrationStatusEnum = pgEnum("integration_status", [
  "not_connected",
  "authorization_pending",
  "validating",
  "syncing",
  "connected",
  "attention_required",
  "degraded",
  "reconnecting",
  "disconnected",
]);
export const eventProcessingEnum = pgEnum("event_processing_status", [
  "received",
  "processed",
  "failed",
]);
export const operationStatusEnum = pgEnum("operation_status", [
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

/* ------------------------------------------------------- identity / auth */

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(), // stored lower-cased
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** Set when the person proves control of the address (verification link, password reset or invitation link). */
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    /** sha256(token) — the raw token only ever lives in the user's cookie. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activeTenantId: uuid("active_tenant_id"),
    activeStoreId: uuid("active_store_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/* ------------------------------------------------------- tenants / stores */

export const tenants = pgTable("tenants", {
  id: id(),
  name: text("name").notNull(),
  status: tenantStatusEnum("status").notNull().default("active"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull(),
    status: membershipStatusEnum("status").notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId] }), index("memberships_user_idx").on(t.userId)],
);

export const stores = pgTable(
  "stores",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    mode: storeModeEnum("mode").notNull(),
    platform: storePlatformEnum("platform").notNull(),
    status: storeStatusEnum("status").notNull(),
    country: text("country"),
    currency: text("currency"),
    timezone: text("timezone"),
    websiteUrl: text("website_url"),
    /** Public subdomain label for native storefronts (`<slug>.<root domain>`); null for connected stores. */
    slug: text("slug"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("stores_tenant_id_id_key").on(t.tenantId, t.id),
    unique("stores_slug_key").on(t.slug),
    index("stores_tenant_idx").on(t.tenantId),
  ],
);

/* ------------------------------------------------------------ integrations */

export const integrations = pgTable(
  "integrations",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    provider: storePlatformEnum("provider").notNull(),
    status: integrationStatusEnum("status").notNull(),
    /** Public, non-secret identifier safe to embed in browser code. */
    publicSiteId: text("public_site_id").notNull().unique(),
    capabilities: jsonb("capabilities").$type<string[]>().notNull().default([]),
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    lastErrorSummary: text("last_error_summary"),
    connectedAt: timestamp("connected_at", { withTimezone: true }),
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete(
      "cascade",
    ),
    unique("integrations_tenant_id_id_key").on(t.tenantId, t.id),
    /** Target for api_keys' composite FK: a key's store must be its integration's store. */
    unique("integrations_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    /** One integration per store (reconnect reuses the same row). */
    unique("integrations_tenant_store_key").on(t.tenantId, t.storeId),
  ],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    integrationId: uuid("integration_id").notNull(),
    /** First characters of the secret, shown in UI so merchants can tell keys apart. */
    prefix: text("prefix").notNull(),
    /** sha256 of the full secret. The raw secret is shown exactly once. */
    secretHash: text("secret_hash").notNull().unique(),
    label: text("label").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete(
      "cascade",
    ),
    foreignKey({
      columns: [t.tenantId, t.storeId, t.integrationId],
      foreignColumns: [integrations.tenantId, integrations.storeId, integrations.id],
    }).onDelete("cascade"),
    /** At most one active key per integration — makes concurrent rotations safe. */
    uniqueIndex("api_keys_one_active_per_integration")
      .on(t.integrationId)
      .where(sql`${t.revokedAt} is null`),
  ],
);

/* ------------------------------------------------------------------ events */

export const events = pgTable(
  "events",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** Producer-supplied idempotency id; unique per store. */
    eventId: text("event_id").notNull(),
    eventName: text("event_name").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    source: text("source").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb("payload").notNull(),
    processingStatus: eventProcessingEnum("processing_status").notNull().default("received"),
    traceId: text("trace_id").notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete(
      "cascade",
    ),
    unique("events_store_event_id_key").on(t.storeId, t.eventId),
    index("events_store_received_idx").on(t.tenantId, t.storeId, t.receivedAt),
    // Stop-rule rechecks look events up by (store, name, time) before every automation send.
    index("events_store_name_occurred_idx").on(t.tenantId, t.storeId, t.eventName, t.occurredAt),
  ],
);

/* ------------------------------------------- operations (persisted jobs) */

export const operations = pgTable(
  "operations",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    storeId: uuid("store_id"),
    kind: text("kind").notNull(),
    status: operationStatusEnum("status").notNull().default("queued"),
    idempotencyKey: text("idempotency_key"),
    input: jsonb("input").notNull().default({}),
    progress: jsonb("progress"),
    result: jsonb("result"),
    errorSummary: text("error_summary"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete(
      "cascade",
    ),
    unique("operations_tenant_idem_key").on(t.tenantId, t.idempotencyKey),
    index("operations_claim_idx").on(t.status, t.runAfter),
    index("operations_tenant_idx").on(t.tenantId, t.createdAt),
  ],
);

/* -------------------------------------------------------------- audit log */

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    tenantId: uuid("tenant_id"),
    storeId: uuid("store_id"),
    actorType: text("actor_type").notNull(), // user | api_key | system
    actorId: text("actor_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    summary: jsonb("summary"),
    traceId: text("trace_id"),
    isSensitive: boolean("is_sensitive").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("audit_tenant_idx").on(t.tenantId, t.createdAt)],
);

/* ---------------------------------------------------- AI usage & cost ledger */

export const aiRequestStatusEnum = pgEnum("ai_request_status", [
  "reserved", // admitted and counted against the cap; provider call in flight
  "succeeded",
  "failed",
  "timed_out",
  "rejected", // refused before any provider call (cap, policy, disabled)
]);

/**
 * Versioned provider/model pricing (provider COST, not merchant price). Values are supplied
 * by configuration after checking the provider's official pricing page; never hardcoded in code.
 */
export const aiPricing = pgTable(
  "ai_pricing",
  {
    id: id(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    /** Micro-units of `currency` per 1,000,000 tokens (1 USD = 1,000,000 micros). */
    inputMicrosPerMTok: bigint("input_micros_per_mtok", { mode: "number" }).notNull(),
    outputMicrosPerMTok: bigint("output_micros_per_mtok", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    /** Where/when the numbers were verified, e.g. "provider pricing page, 2026-12-13". */
    verificationNote: text("verification_note").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("ai_pricing_version_key").on(t.provider, t.model, t.effectiveFrom)],
);

/** Per-tenant AI cap. Overage is BLOCKED unless a founder-approved billing setup says otherwise. */
export const aiTenantLimits = pgTable(
  "ai_tenant_limits",
  {
    tenantId: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Calendar-month cap in tokens (input + output). Null = use the platform default safety cap (never unlimited). */
    monthlyUnitCap: bigint("monthly_unit_cap", { mode: "number" }),
    overagePolicy: text("overage_policy").notNull().default("block"), // block | allow
    alertThresholdPct: integer("alert_threshold_pct").notNull().default(80),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("ai_limits_overage_policy_chk", sql`${t.overagePolicy} in ('block','allow')`),
    check("ai_limits_cap_chk", sql`${t.monthlyUnitCap} is null or ${t.monthlyUnitCap} >= 0`),
  ],
);

export const aiUsage = pgTable(
  "ai_usage",
  {
    id: id(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Plain column (no FK): usage and cost history must outlive a store. Tenant scoping is enforced in the service. */
    storeId: uuid("store_id"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    /** Caller-supplied idempotency key: a retry/replay never meters twice. */
    requestId: text("request_id").notNull(),
    featureKey: text("feature_key").notNull(),
    taskType: text("task_type").notNull(),
    provider: text("provider"),
    model: text("model"),
    operation: text("operation").notNull().default("text_generation"),
    status: aiRequestStatusEnum("status").notNull(),
    errorCategory: text("error_category"),
    inputUnits: integer("input_units").notNull().default(0),
    outputUnits: integer("output_units").notNull().default(0),
    /** Units reserved against the cap while the call is in flight. */
    reservedUnits: integer("reserved_units").notNull().default(0),
    /** Lease: a reservation past this instant no longer counts against the cap and is swept as abandoned. */
    reservedUntil: timestamp("reserved_until", { withTimezone: true }),
    costEstimateMicros: bigint("cost_estimate_micros", { mode: "number" }),
    /** Filled only by reconciliation against authoritative provider data. */
    costActualMicros: bigint("cost_actual_micros", { mode: "number" }),
    currency: text("currency"),
    pricingId: uuid("pricing_id").references(() => aiPricing.id),
    fallbackFrom: text("fallback_from"),
    fallbackTo: text("fallback_to"),
    attempts: integer("attempts").notNull().default(0),
    traceId: text("trace_id").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    /** Safe operational metadata only. Never prompts, outputs or secrets. */
    metadata: jsonb("metadata").notNull().default({}),
  },
  (t) => [
    unique("ai_usage_tenant_request_key").on(t.tenantId, t.requestId),
    index("ai_usage_tenant_time_idx").on(t.tenantId, t.requestedAt),
    index("ai_usage_reserved_idx").on(t.status, t.reservedUntil),
    /** Platform tenant list sums recent usage across all tenants. */
    index("ai_usage_requested_at_idx").on(t.requestedAt),
  ],
);

export type User = typeof users.$inferSelect;
export type Tenant = typeof tenants.$inferSelect;
export type Store = typeof stores.$inferSelect;
export type Integration = typeof integrations.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type Operation = typeof operations.$inferSelect;
export type Role = (typeof roleEnum.enumValues)[number];
export type StoreStatus = (typeof storeStatusEnum.enumValues)[number];
export type IntegrationStatus = (typeof integrationStatusEnum.enumValues)[number];
export type OperationStatus = (typeof operationStatusEnum.enumValues)[number];

/* Module schemas (one file per module so parallel work never conflicts). */
export * from "./schema-catalogue";
export * from "./schema-automation";
export * from "./schema-usage";
export * from "./schema-orders";
export * from "./schema-commerce-review";
export * from "./schema-pricing";
export * from "./schema-storefront";
export * from "./schema-templates";
export * from "./schema-ops";
export * from "./schema-brand";
export * from "./schema-domains";
export * from "./schema-seo";
export * from "./schema-platform";
export * from "./schema-limits";
export * from "./schema-account";
export * from "./schema-design";
export * from "./schema-commerce";
export * from "./schema-connectors";
export * from "./schema-assistant";
export * from "./schema-media";
export * from "./schema-buyer";
export * from "./schema-blog";
export * from "./schema-unified-ops";
