/**
 * SEO foundation (Growth Studio phase A): per-entity search/social metadata and redirects.
 * Every table carries tenant_id + store_id with the composite FK to stores(tenant_id, id).
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, check, foreignKey, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { stores } from "./schema";

export const SEO_ENTITY_TYPES = ["home", "product", "category", "page", "blog_post"] as const;
export type SeoEntityType = (typeof SEO_ENTITY_TYPES)[number];
export const SEO_ROBOTS = ["index", "noindex"] as const;
export type SeoRobots = (typeof SEO_ROBOTS)[number];

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export const seoMeta = pgTable(
  "seo_meta",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    entityType: text("entity_type").$type<SeoEntityType>().notNull(),
    /** Null only for `home`. */
    entityId: uuid("entity_id"),
    metaTitle: text("meta_title").notNull().default(""),
    metaDescription: text("meta_description").notNull().default(""),
    canonicalUrl: text("canonical_url"),
    robots: text("robots").$type<SeoRobots>().notNull().default("index"),
    ogTitle: text("og_title").notNull().default(""),
    ogDescription: text("og_description").notNull().default(""),
    ogImageUrl: text("og_image_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "seo_meta_store_fk"),
    // NULL entity_id (home) must also be unique per store.
    unique("seo_meta_entity_key").on(t.storeId, t.entityType, t.entityId).nullsNotDistinct(),
    check("seo_meta_title_len", sql`char_length(${t.metaTitle}) <= 70`),
    check("seo_meta_desc_len", sql`char_length(${t.metaDescription}) <= 170`),
    check("seo_meta_entity_type", sql`${t.entityType} in ('home', 'product', 'category', 'page', 'blog_post')`),
    check("seo_meta_robots", sql`${t.robots} in ('index', 'noindex')`),
    check("seo_meta_og_title_len", sql`char_length(${t.ogTitle}) <= 70`),
    check("seo_meta_og_desc_len", sql`char_length(${t.ogDescription}) <= 170`),
    check("seo_meta_home_no_id", sql`(${t.entityType} = 'home') = (${t.entityId} is null)`),
    index("seo_meta_store_idx").on(t.tenantId, t.storeId),
  ],
);

export const storeRedirects = pgTable(
  "store_redirects",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    fromPath: text("from_path").notNull(),
    toPath: text("to_path").notNull(),
    status: integer("status").notNull().default(301),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "store_redirects_store_fk"),
    unique("store_redirects_from_key").on(t.storeId, t.fromPath),
    check("store_redirects_status", sql`${t.status} in (301, 302)`),
    index("store_redirects_store_idx").on(t.tenantId, t.storeId),
  ],
);

export type SeoMeta = typeof seoMeta.$inferSelect;
export type StoreRedirect = typeof storeRedirects.$inferSelect;
