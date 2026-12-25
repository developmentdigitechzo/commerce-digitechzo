/**
 * Storefront design engine tables (Growth Studio phases B and C).
 *  - store_home_designs: ONE row per store holding the editable DRAFT homepage config and which version is live.
 *  - store_home_versions: append-only history. Publishing and rolling back each write a NEW row; nothing updates or
 *    deletes a version row (they disappear only with the store).
 * Both carry tenant_id and reference stores through the composite FK (tenant_id, store_id) -> stores(tenant_id, id).
 * The draft is never read by public code paths; the public store reads only the published version row.
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { stores } from "./schema";
import type { HomeConfig } from "@/lib/design/types";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export const storeHomeDesigns = pgTable(
  "store_home_designs",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    packId: text("pack_id").notNull(),
    draft: jsonb("draft").$type<HomeConfig>().notNull(),
    draftUpdatedBy: uuid("draft_updated_by"),
    draftUpdatedAt: timestamp("draft_updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Version number in store_home_versions that shoppers see. Null = nothing published yet. */
    publishedVersion: integer("published_version"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [storeFk(t, "store_home_designs_store_fk"), unique("store_home_designs_store_key").on(t.storeId)],
);

export const storeHomeVersions = pgTable(
  "store_home_versions",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    version: integer("version").notNull(),
    packId: text("pack_id").notNull(),
    packVersion: integer("pack_version").notNull(),
    config: jsonb("config").$type<HomeConfig>().notNull(),
    /** publish | rollback */
    action: text("action").notNull(),
    /** Set only for rollback: the version whose config was restored. */
    restoredFrom: integer("restored_from"),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "store_home_versions_store_fk"),
    unique("store_home_versions_store_version_key").on(t.storeId, t.version),
    check("store_home_versions_version_positive", sql`${t.version} >= 1`),
    check("store_home_versions_action", sql`${t.action} in ('publish','rollback')`),
    index("store_home_versions_store_idx").on(t.tenantId, t.storeId, t.version),
  ],
);

export type StoreHomeDesign = typeof storeHomeDesigns.$inferSelect;
export type StoreHomeVersion = typeof storeHomeVersions.$inferSelect;
