/**
 * Merchant confirmations about commerce settings (M6b). Kept in its own file so parallel work on
 * schema.ts / schema-orders.ts does not collide. One row per store; the row exists only after a
 * merchant with store.update explicitly confirmed that shipping and tax were reviewed.
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, foreignKey, pgTable, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { stores } from "./schema";

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export const storeCommerceReviews = pgTable(
  "store_commerce_reviews",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** When a merchant confirmed shipping and tax were reviewed (0 shipping / 0 tax is a valid decision). */
    shippingTaxReviewedAt: timestamp("shipping_tax_reviewed_at", { withTimezone: true }).notNull(),
    reviewedBy: uuid("reviewed_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [storeFk(t, "store_commerce_reviews_store_fk"), unique("store_commerce_reviews_store_key").on(t.tenantId, t.storeId)],
);

export type StoreCommerceReview = typeof storeCommerceReviews.$inferSelect;
