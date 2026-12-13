/**
 * Template foundation tables: per-store enabled capabilities and immutable configuration versions.
 * Both are tenant- and store-scoped through the composite FK (tenant_id, store_id) -> stores(tenant_id, id).
 *
 * `store_config_versions` rows are append-only: nothing in the code base updates or deletes them
 * (they disappear only when the store itself is deleted). A rollback writes a NEW row.
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { stores } from "./schema";
import type { ConfigDiffStored, StoreConfigSnapshot } from "@/server/modules/template-types";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

/** Live enabled-capabilities record. Only capabilities with status "available" ever get a row. */
export const storeCapabilities = pgTable(
  "store_capabilities",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    capabilityKey: text("capability_key").notNull(),
    enabled: boolean("enabled").notNull(),
    /** template = written by applying a template (templates may change it); merchant = a merchant decision (never overwritten silently). */
    source: text("source").notNull().default("template"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "store_capabilities_store_fk"),
    unique("store_capabilities_store_key").on(t.storeId, t.capabilityKey),
    check("store_capabilities_source", sql`${t.source} in ('template','merchant')`),
  ],
);

/** Immutable history of store configuration. The highest version per store is the active one. */
export const storeConfigVersions = pgTable(
  "store_config_versions",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    version: integer("version").notNull(),
    templateId: text("template_id").notNull(),
    templateVersion: integer("template_version").notNull(),
    /** provision | apply | rollback */
    source: text("source").notNull(),
    /** provision | additive | override | rollback */
    mode: text("mode").notNull(),
    /** Set only for source = rollback: the version whose snapshot was restored. */
    rolledBackTo: integer("rolled_back_to"),
    /** User id; null for system provisioning. Kept as plain uuid so history survives user changes. */
    appliedBy: uuid("applied_by"),
    snapshot: jsonb("snapshot").$type<StoreConfigSnapshot>().notNull(),
    /** What this change added / changed / kept / removed. */
    diff: jsonb("diff").$type<ConfigDiffStored>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "store_config_versions_store_fk"),
    unique("store_config_versions_store_version_key").on(t.storeId, t.version),
    check("store_config_versions_version_positive", sql`${t.version} >= 1`),
    check("store_config_versions_source", sql`${t.source} in ('provision','apply','rollback')`),
    index("store_config_versions_store_idx").on(t.tenantId, t.storeId, t.version),
  ],
);

export type StoreCapability = typeof storeCapabilities.$inferSelect;
export type StoreConfigVersion = typeof storeConfigVersions.$inferSelect;
