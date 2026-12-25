/**
 * Blog (native stores): posts per store. The body is plain text with light markdown conventions and is NEVER
 * stored or rendered as HTML (see src/lib/blog-body.ts). Tenant-owned: tenant_id + store_id with the composite FK
 * to stores(tenant_id, id); the optional cover photo is tied to the same store by a composite FK.
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, check, foreignKey, index, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { stores, users } from "./schema";
import { mediaAssets } from "./schema-media";

export const BLOG_STATUSES = ["draft", "published", "archived"] as const;
export type BlogStatus = (typeof BLOG_STATUSES)[number];

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export const blogPosts = pgTable(
  "blog_posts",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    excerpt: text("excerpt").notNull().default(""),
    body: text("body").notNull().default(""),
    coverMediaId: uuid("cover_media_id"),
    seoTitle: text("seo_title").notNull().default(""),
    seoDescription: text("seo_description").notNull().default(""),
    status: text("status").$type<BlogStatus>().notNull().default("draft"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** Who last created or wrote the post (a user of the same organization). */
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    /** How the draft was started: "manual", "template" (assistant plain template) or "ai" (merchant's own AI key). */
    origin: text("origin").notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "blog_posts_store_fk"),
    foreignKey({ name: "blog_posts_cover_fk", columns: [t.tenantId, t.storeId, t.coverMediaId], foreignColumns: [mediaAssets.tenantId, mediaAssets.storeId, mediaAssets.id] }),
    unique("blog_posts_store_slug_key").on(t.storeId, t.slug),
    unique("blog_posts_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    check("blog_posts_status", sql`${t.status} in ('draft', 'published', 'archived')`),
    check("blog_posts_origin", sql`${t.origin} in ('manual', 'template', 'ai')`),
    check("blog_posts_published_at", sql`(${t.status} <> 'published') or ${t.publishedAt} is not null`),
    index("blog_posts_store_status_idx").on(t.tenantId, t.storeId, t.status, t.publishedAt),
  ],
);

export type BlogPost = typeof blogPosts.$inferSelect;
