/**
 * Orders module tables (native store checkout, M6a).
 *
 * Every table carries tenant_id + store_id with the composite FK (tenant_id, store_id) -> stores,
 * and children reference parents through composite keys, so a row can never point at another
 * tenant's or another store's parent. Money is integer minor units of the store currency.
 * order_items snapshot the catalogue at purchase time: later catalogue edits never change history.
 * order_events is append-only by convention (the service only ever inserts).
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
import { products, variants } from "./schema-catalogue";
import { stores } from "./schema";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const orderStatusEnum = pgEnum("order_status", ["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"]);
export const paymentStatusEnum = pgEnum("payment_status", [
  "pay_on_delivery",
  "awaiting_payment",
  "paid",
  "failed",
  "cancelled",
  "refunded",
]);
export const paymentMethodEnum = pgEnum("payment_method", ["cod", "online", "counter"]);

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export interface ShippingAddress {
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  postalCode: string;
  /** ISO 3166-1 alpha-2, upper-case. */
  country: string;
  /** India only: the state/UT code chosen at checkout (e.g. "TN"). Drives delivery zones and the GST split. */
  stateCode?: string;
}

/** The delivery method the buyer chose, copied onto the order (later rate edits never change it). */
export interface OrderShippingMethod {
  /** Rate id, "flat" for the store-wide flat fee, "pickup" for store pickup. */
  id: string;
  kind: "flat" | "rate" | "pickup";
  name: string;
  /** Merchant-entered delivery estimate text, if any. Never generated. */
  etaText: string | null;
}

/** Seller details frozen onto the order when its invoice number is issued. */
export interface InvoiceSeller {
  legalName: string | null;
  address: string | null;
  taxId: string | null;
  taxIdLabel: string | null;
}

/** One row per store. Also owns the per-store order-number counter (row lock = safe allocation). */
export const storeCommerceSettings = pgTable(
  "store_commerce_settings",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** Flat shipping fee in minor units. Default 0 = no fee configured (never an invented price). */
    shippingFlatMinor: integer("shipping_flat_minor").notNull().default(0),
    /** Orders with subtotal >= this ship free. Null = no free-shipping threshold. */
    freeShippingOverMinor: integer("free_shipping_over_minor"),
    /** Tax rate in basis points (1800 = 18%). Default 0 = no tax configured. */
    taxRateBp: integer("tax_rate_bp").notNull().default(0),
    taxInclusive: boolean("tax_inclusive").notNull().default(false),
    codEnabled: boolean("cod_enabled").notNull().default(false),
    onlinePaymentEnabled: boolean("online_payment_enabled").notNull().default(false),
    /** Minutes an online order may wait for payment before it is cancelled and its stock released. Null = use the platform default (env). */
    unpaidOrderExpiryMinutes: integer("unpaid_order_expiry_minutes"),
    /** Next human order number to hand out (first order is #1001). */
    nextOrderNumber: integer("next_order_number").notNull().default(1001),
    /** "simple" = one rate per destination; "gst_india" = CGST+SGST / IGST split for deliveries inside India. */
    taxMode: text("tax_mode").notNull().default("simple"),
    /** Seller's state/UT code (India). Needed for the GST split. */
    originState: text("origin_state"),
    /** Whether the delivery charge is taxed (at the destination's default rate). */
    shippingTaxable: boolean("shipping_taxable").notNull().default(true),
    sellerLegalName: text("seller_legal_name"),
    sellerAddress: text("seller_address"),
    sellerTaxId: text("seller_tax_id"),
    sellerTaxIdLabel: text("seller_tax_id_label"),
    /** Days after delivery during which a buyer may request a return. Null = returns are not offered online. */
    returnWindowDays: integer("return_window_days"),
    /** Next invoice number to hand out (issued when an order ships). Row lock = gap-free allocation. */
    nextInvoiceNumber: integer("next_invoice_number").notNull().default(1),
    pickupEnabled: boolean("pickup_enabled").notNull().default(false),
    pickupInstructions: text("pickup_instructions"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "store_commerce_settings_store_fk"),
    unique("store_commerce_settings_store_key").on(t.tenantId, t.storeId),
    check("store_commerce_settings_amounts", sql`${t.shippingFlatMinor} >= 0 and (${t.freeShippingOverMinor} is null or ${t.freeShippingOverMinor} > 0)`),
    check("store_commerce_settings_tax", sql`${t.taxRateBp} between 0 and 10000`),
    check("store_commerce_settings_tax_mode", sql`${t.taxMode} in ('simple', 'gst_india')`),
    check("store_commerce_settings_return_window", sql`${t.returnWindowDays} is null or ${t.returnWindowDays} between 1 and 365`),
    check("store_commerce_settings_expiry", sql`${t.unpaidOrderExpiryMinutes} is null or ${t.unpaidOrderExpiryMinutes} between 5 and 10080`),
  ],
);

export const storeCustomers = pgTable(
  "store_customers",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** Lower-cased, trimmed. */
    email: text("email"),
    /** Digits with optional leading +. */
    phone: text("phone"),
    name: text("name").notNull(),
    marketingConsent: boolean("marketing_consent").notNull().default(false),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "store_customers_store_fk"),
    unique("store_customers_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    uniqueIndex("store_customers_store_email_key").on(t.storeId, t.email).where(sql`${t.email} is not null`),
    uniqueIndex("store_customers_store_phone_key").on(t.storeId, t.phone).where(sql`${t.phone} is not null`),
    check("store_customers_contact", sql`${t.email} is not null or ${t.phone} is not null`),
    check("store_customers_consent", sql`not ${t.marketingConsent} or ${t.consentAt} is not null`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** Per-store sequential human number. */
    orderNumber: integer("order_number").notNull(),
    status: orderStatusEnum("status").notNull().default("placed"),
    paymentStatus: paymentStatusEnum("payment_status").notNull(),
    paymentMethod: paymentMethodEnum("payment_method").notNull(),
    currency: text("currency").notNull(),
    subtotalMinor: integer("subtotal_minor").notNull(),
    shippingMinor: integer("shipping_minor").notNull(),
    taxMinor: integer("tax_minor").notNull(),
    totalMinor: integer("total_minor").notNull(),
    /** Tax rules in force when the order was priced (settings can change later). */
    taxRateBp: integer("tax_rate_bp").notNull(),
    taxInclusive: boolean("tax_inclusive").notNull(),
    customerId: uuid("customer_id").notNull(),
    /** Contact snapshot: the customer record can change later, the order's contact does not. */
    contactName: text("contact_name").notNull(),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    shippingAddress: jsonb("shipping_address").$type<ShippingAddress>().notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    /** Fingerprint of the request that created the order; a replay with a different body is refused. */
    requestHash: text("request_hash").notNull(),
    /** sha256 of the buyer's unguessable order link token (shown once). Null only for orders placed before tokens existed. */
    accessTokenHash: text("access_token_hash"),
    /** Coupon discount on goods (already allocated across order_items.discount_minor). */
    discountMinor: integer("discount_minor").notNull().default(0),
    /** The coupon code as applied (upper-case). Null = no coupon. */
    discountCode: text("discount_code"),
    /** Part of shipping_minor that is the cash-on-delivery surcharge. */
    codFeeMinor: integer("cod_fee_minor").notNull().default(0),
    shippingMethod: jsonb("shipping_method").$type<OrderShippingMethod>(),
    /** Sum of recorded refunds. Never exceeds total_minor. */
    refundedMinor: integer("refunded_minor").notNull().default(0),
    /** Per-store sequential, gap-free. Issued when the order is marked shipped. */
    invoiceNumber: integer("invoice_number"),
    invoicedAt: timestamp("invoiced_at", { withTimezone: true }),
    invoiceSeller: jsonb("invoice_seller").$type<InvoiceSeller>(),
    carrier: text("carrier"),
    trackingNumber: text("tracking_number"),
    /** https only (validated on write). */
    trackingUrl: text("tracking_url"),
    /** storefront | manual (entered by staff for a phone / WhatsApp order) | counter (billed at the shop counter). */
    source: text("source").notNull().default("storefront"),
    createdByUserId: text("created_by_user_id"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    /** Money-affecting situation the merchant must resolve (e.g. "paid_after_cancel"). Null = nothing to do. */
    attentionReason: text("attention_reason"),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    packedAt: timestamp("packed_at", { withTimezone: true }),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    /** Set together with the cancellation when stock was returned to the shelf. */
    restockedAt: timestamp("restocked_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "orders_store_fk"),
    foreignKey({
      name: "orders_customer_fk",
      columns: [t.tenantId, t.storeId, t.customerId],
      foreignColumns: [storeCustomers.tenantId, storeCustomers.storeId, storeCustomers.id],
    }),
    unique("orders_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    unique("orders_store_number_key").on(t.storeId, t.orderNumber),
    unique("orders_store_idempotency_key").on(t.storeId, t.idempotencyKey),
    uniqueIndex("orders_store_access_token_key").on(t.storeId, t.accessTokenHash).where(sql`${t.accessTokenHash} is not null`),
    /** The expiry job scans unpaid online orders by age. */
    index("orders_unpaid_expiry_idx").on(t.placedAt).where(sql`${t.status} = 'placed' and ${t.paymentStatus} = 'awaiting_payment'`),
    check("orders_amounts", sql`${t.subtotalMinor} >= 0 and ${t.shippingMinor} >= 0 and ${t.taxMinor} >= 0 and ${t.totalMinor} >= 0`),
    check(
      "orders_total_matches",
      sql`${t.totalMinor}::bigint = ${t.subtotalMinor}::bigint - ${t.discountMinor}::bigint + ${t.shippingMinor}::bigint + (case when ${t.taxInclusive} then 0 else ${t.taxMinor}::bigint end)`,
    ),
    check(
      "orders_extra_amounts",
      sql`${t.discountMinor} between 0 and ${t.subtotalMinor} and ${t.codFeeMinor} between 0 and ${t.shippingMinor} and ${t.refundedMinor} between 0 and ${t.totalMinor}`,
    ),
    check("orders_source", sql`${t.source} in ('storefront', 'manual', 'counter')`),
    uniqueIndex("orders_store_invoice_key").on(t.storeId, t.invoiceNumber).where(sql`${t.invoiceNumber} is not null`),
    check("orders_contact", sql`${t.contactEmail} is not null or ${t.contactPhone} is not null`),
    index("orders_store_placed_idx").on(t.tenantId, t.storeId, t.placedAt),
    index("orders_store_status_idx").on(t.tenantId, t.storeId, t.status),
    index("orders_store_email_idx").on(t.tenantId, t.storeId, t.contactEmail),
    /** Platform overview and tenant list count recent orders across all tenants. */
    index("orders_placed_at_idx").on(t.placedAt),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    orderId: uuid("order_id").notNull(),
    productId: uuid("product_id").notNull(),
    variantId: uuid("variant_id").notNull(),
    /** Snapshots: never re-read from the catalogue. */
    productName: text("product_name").notNull(),
    variantSku: text("variant_sku").notNull(),
    variantTitle: text("variant_title").notNull(),
    optionValues: jsonb("option_values").$type<Record<string, string>>().notNull().default({}),
    unitPriceMinor: integer("unit_price_minor").notNull(),
    quantity: integer("quantity").notNull(),
    lineTotalMinor: integer("line_total_minor").notNull(),
    /** True when stock was taken for this line, so a cancellation knows exactly what to give back. */
    stockDecremented: boolean("stock_decremented").notNull(),
    /** This line's share of the order's coupon discount. */
    discountMinor: integer("discount_minor").notNull().default(0),
    /** Tax on this line (after discount). For tax-inclusive prices it is contained in the line total. */
    taxMinor: integer("tax_minor").notNull().default(0),
    /** Combined rate applied to this line, basis points. */
    taxRateBp: integer("tax_rate_bp").notNull().default(0),
    hsnCode: text("hsn_code"),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "order_items_store_fk"),
    foreignKey({
      name: "order_items_order_fk",
      columns: [t.tenantId, t.storeId, t.orderId],
      foreignColumns: [orders.tenantId, orders.storeId, orders.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "order_items_variant_fk",
      columns: [t.tenantId, t.storeId, t.variantId],
      foreignColumns: [variants.tenantId, variants.storeId, variants.id],
    }),
    foreignKey({
      name: "order_items_product_fk",
      columns: [t.tenantId, t.storeId, t.productId],
      foreignColumns: [products.tenantId, products.storeId, products.id],
    }),
    unique("order_items_order_variant_key").on(t.orderId, t.variantId),
    unique("order_items_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    check("order_items_discount", sql`${t.discountMinor} between 0 and ${t.lineTotalMinor} and ${t.taxMinor} >= 0`),
    check("order_items_amounts", sql`${t.quantity} > 0 and ${t.unitPriceMinor} >= 0 and ${t.lineTotalMinor}::bigint = ${t.unitPriceMinor}::bigint * ${t.quantity}::bigint`),
    index("order_items_order_idx").on(t.tenantId, t.storeId, t.orderId),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    orderId: uuid("order_id").notNull(),
    /** cod | fake (a real provider id is added only after founder approval, D-02). */
    provider: text("provider").notNull(),
    method: paymentMethodEnum("method").notNull(),
    status: paymentStatusEnum("status").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    /** The provider's reference. Unique per (store, provider): a replayed confirmation cannot hit two payments. */
    providerReference: text("provider_reference"),
    idempotencyKey: text("idempotency_key").notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    failureReason: text("failure_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "payments_store_fk"),
    foreignKey({
      name: "payments_order_fk",
      columns: [t.tenantId, t.storeId, t.orderId],
      foreignColumns: [orders.tenantId, orders.storeId, orders.id],
    }).onDelete("cascade"),
    unique("payments_store_idempotency_key").on(t.storeId, t.idempotencyKey),
    uniqueIndex("payments_store_provider_ref_key").on(t.storeId, t.provider, t.providerReference).where(sql`${t.providerReference} is not null`),
    check("payments_amount", sql`${t.amountMinor} >= 0`),
    index("payments_order_idx").on(t.tenantId, t.storeId, t.orderId),
  ],
);

/** Append-only status history of an order. */
export const orderEvents = pgTable(
  "order_events",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    orderId: uuid("order_id").notNull(),
    /** placed | status_changed | payment_changed | cancelled | payment_rejected */
    type: text("type").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    paymentFrom: text("payment_from"),
    paymentTo: text("payment_to"),
    actorType: text("actor_type").notNull(), // user | system | buyer
    actorId: text("actor_id"),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    storeFk(t, "order_events_store_fk"),
    foreignKey({
      name: "order_events_order_fk",
      columns: [t.tenantId, t.storeId, t.orderId],
      foreignColumns: [orders.tenantId, orders.storeId, orders.id],
    }).onDelete("cascade"),
    index("order_events_order_idx").on(t.tenantId, t.storeId, t.orderId, t.createdAt),
  ],
);

export type StoreCommerceSettings = typeof storeCommerceSettings.$inferSelect;
export type StoreCustomer = typeof storeCustomers.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type OrderEvent = typeof orderEvents.$inferSelect;
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
export type PaymentStatus = (typeof paymentStatusEnum.enumValues)[number];
export type PaymentMethod = (typeof paymentMethodEnum.enumValues)[number];
