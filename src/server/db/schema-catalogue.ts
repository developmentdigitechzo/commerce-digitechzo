/**
 * Catalogue module tables (categories, products, variants, inventory + stock ledger).
 * Import shared helpers/tables from "./schema".
 *
 * Every table is tenant-scoped and store-scoped through composite foreign keys, so a
 * row can never reference another tenant's (or another store's) parent row.
 * Money is stored as integer minor units (never floats); the currency is the store's.
 */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { stores } from "./schema";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const productStatusEnum = pgEnum("product_status", ["draft", "active", "archived"]);
export const stockReasonEnum = pgEnum("stock_reason", [
  "initial",
  "restock",
  "correction",
  "damaged",
  "returned",
  "sold",
  "other",
  "stock_audit",
]);

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export const categories = pgTable(
  "categories",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    /** Optional tax classification (HSN/SAC in India) and tax rate (basis points) for products in this category. */
    hsnCode: text("hsn_code"),
    taxRateBp: integer("tax_rate_bp"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "categories_store_fk"),
    check("categories_tax_rate", sql`${t.taxRateBp} is null or ${t.taxRateBp} between 0 and 10000`),
    unique("categories_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    unique("categories_store_slug_key").on(t.storeId, t.slug),
  ],
);

export const products = pgTable(
  "products",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    categoryId: uuid("category_id"),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description").notNull().default(""),
    status: productStatusEnum("status").notNull().default("draft"),
    /** Integer minor units of `currency` (e.g. paise, cents). */
    basePriceMinor: integer("base_price_minor").notNull(),
    currency: text("currency").notNull(),
    /** Optional: overrides the category's HSN code / tax rate. Null = inherit (category, then store default). */
    hsnCode: text("hsn_code"),
    taxRateBp: integer("tax_rate_bp"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "products_store_fk"),
    check("products_tax_rate", sql`${t.taxRateBp} is null or ${t.taxRateBp} between 0 and 10000`),
    foreignKey({
      name: "products_category_fk",
      columns: [t.tenantId, t.storeId, t.categoryId],
      foreignColumns: [categories.tenantId, categories.storeId, categories.id],
    }),
    unique("products_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    unique("products_store_slug_key").on(t.storeId, t.slug),
    check("products_price_non_negative", sql`${t.basePriceMinor} >= 0`),
    index("products_store_status_idx").on(t.tenantId, t.storeId, t.status),
  ],
);

export const variants = pgTable(
  "variants",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    productId: uuid("product_id").notNull(),
    /** Stored upper-cased and trimmed; unique per store. */
    sku: text("sku").notNull(),
    title: text("title").notNull(),
    optionValues: jsonb("option_values").$type<Record<string, string>>().notNull().default({}),
    /** Null = use the product's base price. Integer minor units. */
    priceOverrideMinor: integer("price_override_minor"),
    trackStock: boolean("track_stock").notNull().default(true),
    /** Shipping weight of one unit in grams. Null = not entered (weight-based rates are then not offered). */
    weightGrams: integer("weight_grams"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "variants_store_fk"),
    foreignKey({
      name: "variants_product_fk",
      columns: [t.tenantId, t.storeId, t.productId],
      foreignColumns: [products.tenantId, products.storeId, products.id],
    }),
    unique("variants_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    unique("variants_store_sku_key").on(t.storeId, t.sku),
    check("variants_weight_positive", sql`${t.weightGrams} is null or ${t.weightGrams} between 1 and 1000000`),
    check("variants_price_non_negative", sql`${t.priceOverrideMinor} is null or ${t.priceOverrideMinor} >= 0`),
    index("variants_product_idx").on(t.tenantId, t.storeId, t.productId),
  ],
);

/** One row per variant: current on-hand quantity. Changed only together with a ledger row. */
export const inventoryLevels = pgTable(
  "inventory_levels",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    variantId: uuid("variant_id").notNull(),
    onHand: integer("on_hand").notNull().default(0),
    /** Explicit opt-in to negative stock (backorders). Default false. */
    allowNegative: boolean("allow_negative").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "inventory_levels_store_fk"),
    foreignKey({
      name: "inventory_levels_variant_fk",
      columns: [t.tenantId, t.storeId, t.variantId],
      foreignColumns: [variants.tenantId, variants.storeId, variants.id],
    }),
    unique("inventory_levels_variant_key").on(t.variantId),
    check("inventory_levels_non_negative", sql`${t.allowNegative} or ${t.onHand} >= 0`),
  ],
);

/** Append-only ledger. Rows are only ever inserted; on_hand_after lets the ledger be audited. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    variantId: uuid("variant_id").notNull(),
    delta: integer("delta").notNull(),
    onHandAfter: integer("on_hand_after").notNull(),
    reason: stockReasonEnum("reason").notNull(),
    note: text("note"),
    actorType: text("actor_type").notNull(), // user | system
    actorId: text("actor_id"),
    /** Optional: a second write with the same key in the same store is refused by the database (exactly-once releases). */
    idempotencyKey: text("idempotency_key"),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "stock_movements_store_fk"),
    uniqueIndex("stock_movements_store_idem_key").on(t.storeId, t.idempotencyKey).where(sql`${t.idempotencyKey} is not null`),
    foreignKey({
      name: "stock_movements_variant_fk",
      columns: [t.tenantId, t.storeId, t.variantId],
      foreignColumns: [variants.tenantId, variants.storeId, variants.id],
    }),
    check("stock_movements_delta_nonzero", sql`${t.delta} <> 0`),
    index("stock_movements_variant_idx").on(t.tenantId, t.storeId, t.variantId, t.createdAt),
  ],
);

export type Category = typeof categories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Variant = typeof variants.$inferSelect;
export type InventoryLevel = typeof inventoryLevels.$inferSelect;
export type StockMovement = typeof stockMovements.$inferSelect;
export type ProductStatus = (typeof productStatusEnum.enumValues)[number];
export type StockReason = (typeof stockReasonEnum.enumValues)[number];
