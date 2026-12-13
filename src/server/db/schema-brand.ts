/**
 * Brand knowledge profile tables (Growth Studio Phase G).
 * One live profile per store plus an append-only version history. Both carry tenant_id and the
 * composite FK (tenant_id, store_id) -> stores(tenant_id, id).
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { stores } from "./schema";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export const brandProfiles = pgTable(
  "brand_profiles",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    brandName: text("brand_name").notNull().default(""),
    description: text("description").notNull().default(""),
    industry: text("industry"),
    /** friendly | professional | luxury | playful | simple; null until the merchant chooses. Validated by zod. */
    voice: text("voice"),
    toneNote: text("tone_note").notNull().default(""),
    targetAudience: text("target_audience").notNull().default(""),
    contentLanguage: text("content_language").notNull().default("en"),
    marketingObjectives: text("marketing_objectives").notNull().default(""),
    /** Up to 6 validated #rrggbb strings. */
    brandColours: jsonb("brand_colours").$type<string[]>().notNull().default([]),
    visualStyle: text("visual_style").notNull().default(""),
    promotionalPreferences: text("promotional_preferences").notNull().default(""),
    approvedClaims: jsonb("approved_claims").$type<string[]>().notNull().default([]),
    prohibitedClaims: jsonb("prohibited_claims").$type<string[]>().notNull().default([]),
    regulatedCategory: boolean("regulated_category").notNull().default(false),
    /** Text description only. There is no media library yet, so no file is stored. */
    logoNote: text("logo_note").notNull().default(""),
    version: integer("version").notNull().default(1),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [storeFk(t, "brand_profiles_store_fk"), unique("brand_profiles_store_key").on(t.storeId)],
);

/** Append-only: rows are inserted by saves and reverts and never updated or deleted by application code. */
export const brandProfileVersions = pgTable(
  "brand_profile_versions",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    version: integer("version").notNull(),
    /** save | revert */
    action: text("action").notNull(),
    /** For a revert: the version whose content was restored. */
    revertedFromVersion: integer("reverted_from_version"),
    /** Names of fields that differ from the previous version. */
    changedFields: jsonb("changed_fields").$type<string[]>().notNull().default([]),
    /** Full content of the profile as saved. */
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "brand_profile_versions_store_fk"),
    unique("brand_profile_versions_store_version_key").on(t.storeId, t.version),
    index("brand_profile_versions_store_idx").on(t.tenantId, t.storeId, t.version),
  ],
);

export type BrandProfileRow = typeof brandProfiles.$inferSelect;
export type BrandProfileVersionRow = typeof brandProfileVersions.$inferSelect;
