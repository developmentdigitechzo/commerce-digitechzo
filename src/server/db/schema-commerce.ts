/**
 * Commerce essentials tables: coupons, delivery zones and rates, regional tax rates, immutable order tax
 * lines, returns, refunds and order notes.
 *
 * Every table carries tenant_id + store_id with the composite FK (tenant_id, store_id) -> stores, and
 * children reference parents through composite keys, so a row can never point at another tenant's or
 * another store's parent. Money is integer minor units of the store currency.
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { categories, products } from "./schema-catalogue";
import { orderItems, orders } from "./schema-orders";
import { stores } from "./schema";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");
const orderFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn; orderId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId, t.orderId], foreignColumns: [orders.tenantId, orders.storeId, orders.id] }).onDelete("cascade");

/* ---------------------------------------------------------------- coupons */

export const discounts = pgTable(
  "discounts",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** Stored upper-case; unique per store, so lookups are case-insensitive. */
    code: text("code").notNull(),
    /** percentage | fixed */
    type: text("type").notNull(),
    /** percentage: basis points (1000 = 10%). fixed: minor units of the store currency. */
    value: integer("value").notNull(),
    /** Cart subtotal (before the discount) must be at least this. 0 = no minimum. */
    minOrderMinor: integer("min_order_minor").notNull().default(0),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** Total orders that may use the code. Null = no cap. */
    usageLimit: integer("usage_limit"),
    /** Orders per customer contact (email or phone given at checkout). Null = no cap. */
    perCustomerLimit: integer("per_customer_limit"),
    /** all | products | categories */
    appliesTo: text("applies_to").notNull().default("all"),
    enabled: boolean("enabled").notNull().default(true),
    /** Live count of orders holding the code. Changed only together with a redemption row. */
    usedCount: integer("used_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "discounts_store_fk"),
    unique("discounts_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    unique("discounts_store_code_key").on(t.storeId, t.code),
    check("discounts_type", sql`${t.type} in ('percentage', 'fixed')`),
    check("discounts_applies_to", sql`${t.appliesTo} in ('all', 'products', 'categories')`),
    check("discounts_value", sql`${t.value} > 0 and (${t.type} <> 'percentage' or ${t.value} <= 10000)`),
    check(
      "discounts_limits",
      sql`${t.minOrderMinor} >= 0 and (${t.usageLimit} is null or ${t.usageLimit} > 0) and (${t.perCustomerLimit} is null or ${t.perCustomerLimit} > 0) and ${t.usedCount} >= 0 and (${t.usageLimit} is null or ${t.usedCount} <= ${t.usageLimit})`,
    ),
    check("discounts_window", sql`${t.startsAt} is null or ${t.endsAt} is null or ${t.endsAt} > ${t.startsAt}`),
  ],
);

/** Products or categories a coupon is limited to (exactly one of the two per row). */
export const discountTargets = pgTable(
  "discount_targets",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    discountId: uuid("discount_id").notNull(),
    productId: uuid("product_id"),
    categoryId: uuid("category_id"),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "discount_targets_store_fk"),
    foreignKey({ name: "discount_targets_discount_fk", columns: [t.tenantId, t.storeId, t.discountId], foreignColumns: [discounts.tenantId, discounts.storeId, discounts.id] }).onDelete("cascade"),
    foreignKey({ name: "discount_targets_product_fk", columns: [t.tenantId, t.storeId, t.productId], foreignColumns: [products.tenantId, products.storeId, products.id] }).onDelete("cascade"),
    foreignKey({ name: "discount_targets_category_fk", columns: [t.tenantId, t.storeId, t.categoryId], foreignColumns: [categories.tenantId, categories.storeId, categories.id] }).onDelete("cascade"),
    check("discount_targets_one", sql`(${t.productId} is null) <> (${t.categoryId} is null)`),
    index("discount_targets_discount_idx").on(t.tenantId, t.storeId, t.discountId),
  ],
);

/** One row per order that used a coupon. `released_at` is set when the order is cancelled or expires. */
export const discountRedemptions = pgTable(
  "discount_redemptions",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    discountId: uuid("discount_id").notNull(),
    orderId: uuid("order_id").notNull(),
    /** Contact used at checkout (lower-case email, normalised phone): the per-customer cap counts these. */
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    amountMinor: integer("amount_minor").notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "discount_redemptions_store_fk"),
    foreignKey({ name: "discount_redemptions_discount_fk", columns: [t.tenantId, t.storeId, t.discountId], foreignColumns: [discounts.tenantId, discounts.storeId, discounts.id] }),
    orderFk(t, "discount_redemptions_order_fk"),
    /** One code per order. */
    unique("discount_redemptions_order_key").on(t.orderId),
    check("discount_redemptions_amount", sql`${t.amountMinor} >= 0`),
    index("discount_redemptions_discount_idx").on(t.tenantId, t.storeId, t.discountId, t.createdAt),
  ],
);

/* --------------------------------------------------------------- shipping */

export const shippingZones = pgTable(
  "shipping_zones",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    name: text("name").notNull(),
    /** ISO 3166-1 alpha-2 codes, upper-case. At least one. */
    countries: jsonb("countries").$type<string[]>().notNull(),
    /** India state/UT codes. Empty = every state of the listed countries. */
    states: jsonb("states").$type<string[]>().notNull().default([]),
    /** Postal-code prefixes (digits). Empty = every postal code. */
    postalPrefixes: jsonb("postal_prefixes").$type<string[]>().notNull().default([]),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [storeFk(t, "shipping_zones_store_fk"), unique("shipping_zones_tenant_store_id_key").on(t.tenantId, t.storeId, t.id), index("shipping_zones_store_idx").on(t.tenantId, t.storeId)],
);

export interface WeightTier {
  /** Applies to parcels up to and including this weight. */
  uptoGrams: number;
  priceMinor: number;
}

export const shippingRates = pgTable(
  "shipping_rates",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    zoneId: uuid("zone_id").notNull(),
    name: text("name").notNull(),
    /** flat | weight */
    type: text("type").notNull(),
    /** flat: the fee. weight: unused (0). */
    priceMinor: integer("price_minor").notNull().default(0),
    /** flat only: goods value (after discount) at or above which this rate is free. Null = never free. */
    freeOverMinor: integer("free_over_minor"),
    /** weight only: ascending tiers. A parcel heavier than the last tier is not offered this rate. */
    weightTiers: jsonb("weight_tiers").$type<WeightTier[]>().notNull().default([]),
    /** Extra charge when the buyer pays cash on delivery. 0 = none. */
    codFeeMinor: integer("cod_fee_minor").notNull().default(0),
    /** Merchant-entered estimate ("3 to 5 working days"). Never generated. */
    etaText: text("eta_text"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "shipping_rates_store_fk"),
    foreignKey({ name: "shipping_rates_zone_fk", columns: [t.tenantId, t.storeId, t.zoneId], foreignColumns: [shippingZones.tenantId, shippingZones.storeId, shippingZones.id] }).onDelete("cascade"),
    unique("shipping_rates_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    check("shipping_rates_type", sql`${t.type} in ('flat', 'weight')`),
    check("shipping_rates_amounts", sql`${t.priceMinor} >= 0 and ${t.codFeeMinor} >= 0 and (${t.freeOverMinor} is null or ${t.freeOverMinor} > 0)`),
    index("shipping_rates_zone_idx").on(t.tenantId, t.storeId, t.zoneId),
  ],
);

/* -------------------------------------------------------------------- tax */

/** A merchant-entered tax rate for a destination (country, optionally one region of it). */
export const taxRates = pgTable(
  "tax_rates",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** ISO 3166-1 alpha-2, upper-case. */
    country: text("country").notNull(),
    /** Region / state code, upper-case. Empty string = the whole country. */
    region: text("region").notNull().default(""),
    /** Shown to the buyer and on invoices, e.g. "VAT". */
    label: text("label").notNull(),
    rateBp: integer("rate_bp").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "tax_rates_store_fk"),
    unique("tax_rates_store_region_key").on(t.storeId, t.country, t.region),
    check("tax_rates_rate", sql`${t.rateBp} between 0 and 10000`),
  ],
);

/**
 * Tax actually charged on an order, frozen when the order is placed. Insert-only: later changes to tax
 * settings never touch these rows. order_item_id null = tax on the delivery charge.
 */
export const orderTaxLines = pgTable(
  "order_tax_lines",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    orderId: uuid("order_id").notNull(),
    orderItemId: uuid("order_item_id"),
    /** CGST | SGST | IGST | the merchant's label | "Tax". */
    label: text("label").notNull(),
    /** Parts per million (180000 = 18%), so a half rate such as 0.125% stays exact. */
    ratePpm: integer("rate_ppm").notNull(),
    /** Taxable value the rate was applied to (net of discount; net of tax for inclusive prices). */
    baseMinor: integer("base_minor").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "order_tax_lines_store_fk"),
    orderFk(t, "order_tax_lines_order_fk"),
    foreignKey({ name: "order_tax_lines_item_fk", columns: [t.tenantId, t.storeId, t.orderItemId], foreignColumns: [orderItems.tenantId, orderItems.storeId, orderItems.id] }).onDelete("cascade"),
    check("order_tax_lines_amounts", sql`${t.ratePpm} between 0 and 1000000 and ${t.baseMinor} >= 0 and ${t.amountMinor} >= 0`),
    index("order_tax_lines_order_idx").on(t.tenantId, t.storeId, t.orderId),
  ],
);

/* ---------------------------------------------------- returns and refunds */

export const orderReturns = pgTable(
  "order_returns",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    orderId: uuid("order_id").notNull(),
    /** requested | approved | rejected | received | refunded | exchanged (state-machines.ts). */
    status: text("status").notNull().default("requested"),
    /** What the buyer asked for: refund | exchange. */
    resolution: text("resolution").notNull(),
    reason: text("reason").notNull(),
    /** Shown to the buyer (for example why a request was rejected). */
    merchantNote: text("merchant_note"),
    /** buyer | user (staff recorded it for the customer). */
    requestedBy: text("requested_by").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    /** Amount recorded as refunded for this return. */
    refundMinor: integer("refund_minor").notNull().default(0),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "order_returns_store_fk"),
    orderFk(t, "order_returns_order_fk"),
    unique("order_returns_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    unique("order_returns_store_idempotency_key").on(t.storeId, t.idempotencyKey),
    check("order_returns_status", sql`${t.status} in ('requested', 'approved', 'rejected', 'received', 'refunded', 'exchanged')`),
    check("order_returns_resolution", sql`${t.resolution} in ('refund', 'exchange')`),
    check("order_returns_refund", sql`${t.refundMinor} >= 0`),
    index("order_returns_order_idx").on(t.tenantId, t.storeId, t.orderId),
    index("order_returns_store_status_idx").on(t.tenantId, t.storeId, t.status, t.createdAt),
  ],
);

export const orderReturnItems = pgTable(
  "order_return_items",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    returnId: uuid("return_id").notNull(),
    orderItemId: uuid("order_item_id").notNull(),
    quantity: integer("quantity").notNull(),
    /** Decided when the goods are received: restock | write_off. Null until then. */
    restockAction: text("restock_action"),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "order_return_items_store_fk"),
    foreignKey({ name: "order_return_items_return_fk", columns: [t.tenantId, t.storeId, t.returnId], foreignColumns: [orderReturns.tenantId, orderReturns.storeId, orderReturns.id] }).onDelete("cascade"),
    foreignKey({ name: "order_return_items_item_fk", columns: [t.tenantId, t.storeId, t.orderItemId], foreignColumns: [orderItems.tenantId, orderItems.storeId, orderItems.id] }).onDelete("cascade"),
    unique("order_return_items_return_item_key").on(t.returnId, t.orderItemId),
    check("order_return_items_quantity", sql`${t.quantity} > 0`),
    check("order_return_items_restock", sql`${t.restockAction} is null or ${t.restockAction} in ('restock', 'write_off')`),
    index("order_return_items_return_idx").on(t.tenantId, t.storeId, t.returnId),
  ],
);

/** Every refund that was recorded. "recorded" = noted only, the merchant paid it outside; "sent" = a payment provider confirmed it moved the money. */
export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    orderId: uuid("order_id").notNull(),
    returnId: uuid("return_id"),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    /** recorded | sent */
    status: text("status").notNull().default("recorded"),
    note: text("note"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdByUserId: text("created_by_user_id"),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "refunds_store_fk"),
    orderFk(t, "refunds_order_fk"),
    foreignKey({ name: "refunds_return_fk", columns: [t.tenantId, t.storeId, t.returnId], foreignColumns: [orderReturns.tenantId, orderReturns.storeId, orderReturns.id] }),
    unique("refunds_store_idempotency_key").on(t.storeId, t.idempotencyKey),
    check("refunds_amount", sql`${t.amountMinor} > 0`),
    check("refunds_status", sql`${t.status} in ('recorded', 'sent')`),
    index("refunds_order_idx").on(t.tenantId, t.storeId, t.orderId),
  ],
);

/* ------------------------------------------------------------ order notes */

/** Internal staff notes on an order. Never shown to the buyer. */
export const orderNotes = pgTable(
  "order_notes",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    orderId: uuid("order_id").notNull(),
    body: text("body").notNull(),
    authorUserId: text("author_user_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [storeFk(t, "order_notes_store_fk"), orderFk(t, "order_notes_order_fk"), index("order_notes_order_idx").on(t.tenantId, t.storeId, t.orderId, t.createdAt)],
);

export type Discount = typeof discounts.$inferSelect;
export type DiscountTarget = typeof discountTargets.$inferSelect;
export type DiscountRedemption = typeof discountRedemptions.$inferSelect;
export type ShippingZone = typeof shippingZones.$inferSelect;
export type ShippingRate = typeof shippingRates.$inferSelect;
export type TaxRate = typeof taxRates.$inferSelect;
export type OrderTaxLine = typeof orderTaxLines.$inferSelect;
export type OrderReturn = typeof orderReturns.$inferSelect;
export type OrderReturnItem = typeof orderReturnItems.$inferSelect;
export type Refund = typeof refunds.$inferSelect;
export type OrderNote = typeof orderNotes.$inferSelect;
export type ReturnStatus = "requested" | "approved" | "rejected" | "received" | "refunded" | "exchanged";
