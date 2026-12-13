/**
 * Storefront module tables: per-store theme/settings and content pages.
 * Every table carries tenant_id + store_id with the composite FK to stores(tenant_id, id).
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { stores } from "./schema";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

/** One row per native store. `preset` references a code-defined token set (src/lib/storefront-themes.ts). */
export const storeThemes = pgTable(
  "store_themes",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    preset: text("preset").notNull().default("classic"),
    tagline: text("tagline").notNull().default(""),
    announcement: text("announcement").notNull().default(""),
    /** Ordered list of { key, visible }; validated by zod in the service. */
    sections: jsonb("sections").$type<{ key: string; visible: boolean }[]>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [storeFk(t, "store_themes_store_fk"), unique("store_themes_store_key").on(t.storeId)],
);

/** Content pages (About, Shipping, ...). Body is plain text with light conventions, rendered without HTML. */
export const storePages = pgTable(
  "store_pages",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    slug: text("slug").notNull(),
    /** Set for pages created by the default template; used to re-apply missing defaults. */
    templateKey: text("template_key"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    published: boolean("published").notNull().default(false),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "store_pages_store_fk"),
    unique("store_pages_store_slug_key").on(t.storeId, t.slug),
    unique("store_pages_store_template_key").on(t.storeId, t.templateKey),
    index("store_pages_store_sort_idx").on(t.tenantId, t.storeId, t.sort),
  ],
);

export type StoreTheme = typeof storeThemes.$inferSelect;
export type StorePage = typeof storePages.$inferSelect;
