/**
 * Store connectors (Connect Existing Store: WooCommerce first; Shopify/custom later).
 *
 * - `integration_credentials`: external platform secrets, AES-256-GCM encrypted (src/server/security/secret-box.ts),
 *   bound to tenant/store/kind through AAD. Only a 4-character hint is stored in clear.
 * - `connector_connections`: per-store connector state (site address, last connection test, webhook setup).
 * - `connector_*` mirror tables: READ-ONLY copies of the merchant's external catalogue and recent orders,
 *   keyed by external id (idempotent upserts). They are deliberately separate from the native catalogue and
 *   orders so imported data can never be edited, priced or fulfilled as if it were native (ADR-CON-1).
 * - `connector_webhook_deliveries`: idempotency ledger for signed webhook deliveries.
 *
 * Every table carries tenant_id + store_id with the composite FK to stores(tenant_id, id).
 */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { integrations, stores, users } from "./schema";

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");
const integrationFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn; integrationId: AnyPgColumn }, name: string) =>
  foreignKey({
    name,
    columns: [t.tenantId, t.storeId, t.integrationId],
    foreignColumns: [integrations.tenantId, integrations.storeId, integrations.id],
  }).onDelete("cascade");

export const CREDENTIAL_KINDS = ["woocommerce_rest", "webhook_secret"] as const;
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number];

export const integrationCredentials = pgTable(
  "integration_credentials",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    integrationId: uuid("integration_id").notNull(),
    kind: text("kind").$type<CredentialKind>().notNull(),
    /** `v1.<key id>.<iv>.<tag>.<ciphertext>`; never returned to the browser. */
    ciphertext: text("ciphertext").notNull(),
    /** Last 4 characters of the consumer key (empty for webhook secrets). Display only. */
    hint: text("hint").notNull().default(""),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "integration_credentials_store_fk"),
    integrationFk(t, "integration_credentials_integration_fk"),
    unique("integration_credentials_store_kind_key").on(t.tenantId, t.storeId, t.kind),
  ],
);

export const connectorConnections = pgTable(
  "connector_connections",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    integrationId: uuid("integration_id").notNull(),
    provider: text("provider").notNull(),
    /** Normalized https address of the external store. */
    siteUrl: text("site_url").notNull(),
    /** Store currency as reported by the platform during the last successful test (null = unknown). */
    currency: text("currency"),
    lastTestAt: timestamp("last_test_at", { withTimezone: true }),
    lastTestOk: boolean("last_test_ok"),
    lastTestReason: text("last_test_reason"),
    lastTestMessage: text("last_test_message"),
    webhookSecretIssuedAt: timestamp("webhook_secret_issued_at", { withTimezone: true }),
    lastWebhookAt: timestamp("last_webhook_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "connector_connections_store_fk"),
    integrationFk(t, "connector_connections_integration_fk"),
    unique("connector_connections_store_key").on(t.tenantId, t.storeId),
  ],
);

export const connectorCategories = pgTable(
  "connector_categories",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    slug: text("slug").notNull().default(""),
    parentExternalId: text("parent_external_id"),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "connector_categories_store_fk"),
    unique("connector_categories_external_key").on(t.tenantId, t.storeId, t.provider, t.externalId),
  ],
);

export const connectorProducts = pgTable(
  "connector_products",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    provider: text("provider").notNull(),
    /** product | variation */
    kind: text("kind").notNull(),
    externalId: text("external_id").notNull(),
    parentExternalId: text("parent_external_id"),
    name: text("name").notNull(),
    productType: text("product_type").notNull(),
    status: text("status").notNull(),
    sku: text("sku").notNull().default(""),
    /** Decimal strings exactly as the platform sent them (currency in connector_connections). */
    price: text("price"),
    regularPrice: text("regular_price"),
    stockStatus: text("stock_status"),
    stockQuantity: integer("stock_quantity"),
    categories: jsonb("categories").$type<{ id: string; name: string }[]>().notNull().default([]),
    permalink: text("permalink"),
    externalModifiedAt: timestamp("external_modified_at", { withTimezone: true }),
    /** Set when the platform reported the product deleted (row kept so history stays explainable). */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "connector_products_store_fk"),
    unique("connector_products_external_key").on(t.tenantId, t.storeId, t.provider, t.kind, t.externalId),
    index("connector_products_list_idx").on(t.tenantId, t.storeId, t.kind, t.syncedAt),
  ],
);

export const connectorOrders = pgTable(
  "connector_orders",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    number: text("number").notNull(),
    status: text("status").notNull(),
    currency: text("currency"),
    total: text("total"),
    itemCount: integer("item_count").notNull().default(0),
    customerExternalId: text("customer_external_id"),
    externalCreatedAt: timestamp("external_created_at", { withTimezone: true }),
    externalModifiedAt: timestamp("external_modified_at", { withTimezone: true }),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "connector_orders_store_fk"),
    unique("connector_orders_external_key").on(t.tenantId, t.storeId, t.provider, t.externalId),
    index("connector_orders_list_idx").on(t.tenantId, t.storeId, t.externalCreatedAt),
  ],
);

export const connectorWebhookDeliveries = pgTable(
  "connector_webhook_deliveries",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    provider: text("provider").notNull(),
    /** Platform delivery id header (null when absent). */
    deliveryId: text("delivery_id"),
    topic: text("topic").notNull(),
    /** sha256 of the raw signed body: a replayed body is a duplicate whatever its headers say. */
    bodySha256: text("body_sha256").notNull(),
    /** processed | ignored | failed */
    outcome: text("outcome").notNull(),
    detail: text("detail"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "connector_webhook_deliveries_store_fk"),
    uniqueIndex("connector_webhook_deliveries_delivery_idx")
      .on(t.tenantId, t.storeId, t.deliveryId)
      .where(sql`${t.deliveryId} is not null`),
    unique("connector_webhook_deliveries_body_key").on(t.tenantId, t.storeId, t.topic, t.bodySha256),
    index("connector_webhook_deliveries_recent_idx").on(t.tenantId, t.storeId, t.receivedAt),
  ],
);

export type IntegrationCredential = typeof integrationCredentials.$inferSelect;
export type ConnectorConnection = typeof connectorConnections.$inferSelect;
export type ConnectorProduct = typeof connectorProducts.$inferSelect;
export type ConnectorOrder = typeof connectorOrders.$inferSelect;
