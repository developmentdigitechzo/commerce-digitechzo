/**
 * Buyer (shopper) accounts. A buyer account belongs to ONE store of ONE tenant: the same email at two
 * stores is two unrelated accounts. Completely separate from merchant `users` / `sessions`.
 *
 * Every table carries tenant_id + store_id with the composite FK (tenant_id, store_id) -> stores and
 * children reference parents through (tenant_id, store_id, id), so a row can never point at another
 * tenant's or another store's parent. Only sha256 hashes of session and one-time tokens are stored.
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, check, foreignKey, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { stores, users } from "./schema";
import { products } from "./schema-catalogue";
import { orders, storeCustomers } from "./schema-orders";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

type Scoped = { tenantId: AnyPgColumn; storeId: AnyPgColumn };
const storeFk = (t: Scoped, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");
const accountFk = (t: Scoped & { accountId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId, t.accountId], foreignColumns: [buyerAccounts.tenantId, buyerAccounts.storeId, buyerAccounts.id] }).onDelete("cascade");

export type BuyerAccountStatus = "active" | "deletion_requested";

export const buyerAccounts = pgTable(
  "buyer_accounts",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /** The store's customer record for this email. Linked only once the email is verified (never before). */
    customerId: uuid("customer_id"),
    /** Lower-cased, trimmed. Unique per store. */
    email: text("email").notNull(),
    phone: text("phone"),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    status: text("status").$type<BuyerAccountStatus>().notNull().default("active"),
    deletionRequestedAt: timestamp("deletion_requested_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    storeFk(t, "buyer_accounts_store_fk"),
    foreignKey({
      name: "buyer_accounts_customer_fk",
      columns: [t.tenantId, t.storeId, t.customerId],
      foreignColumns: [storeCustomers.tenantId, storeCustomers.storeId, storeCustomers.id],
    }),
    unique("buyer_accounts_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    unique("buyer_accounts_store_email_key").on(t.storeId, t.email),
    uniqueIndex("buyer_accounts_customer_key").on(t.storeId, t.customerId).where(sql`${t.customerId} is not null`),
    check("buyer_accounts_status_chk", sql`${t.status} in ('active','deletion_requested')`),
    check("buyer_accounts_deletion_chk", sql`(${t.status} = 'deletion_requested') = (${t.deletionRequestedAt} is not null)`),
  ],
);

export const buyerSessions = pgTable(
  "buyer_sessions",
  {
    /** sha256 of the raw cookie token. */
    id: text("id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    accountId: uuid("account_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [accountFk(t, "buyer_sessions_account_fk"), index("buyer_sessions_account_idx").on(t.tenantId, t.storeId, t.accountId), index("buyer_sessions_expiry_idx").on(t.expiresAt)],
);

export type BuyerTokenPurpose = "password_reset" | "email_verify";

export const buyerTokens = pgTable(
  "buyer_tokens",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    accountId: uuid("account_id").notNull(),
    purpose: text("purpose").$type<BuyerTokenPurpose>().notNull(),
    tokenHash: text("token_hash").notNull(),
    /** The address the token was sent to; it only counts while it still equals the account email. */
    email: text("email").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Set when used OR superseded by a newer token. */
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    accountFk(t, "buyer_tokens_account_fk"),
    uniqueIndex("buyer_tokens_hash_key").on(t.tokenHash),
    index("buyer_tokens_account_idx").on(t.tenantId, t.storeId, t.accountId, t.purpose, t.createdAt),
    check("buyer_tokens_purpose_chk", sql`${t.purpose} in ('password_reset','email_verify')`),
  ],
);

export const buyerAddresses = pgTable(
  "buyer_addresses",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    accountId: uuid("account_id").notNull(),
    recipientName: text("recipient_name").notNull(),
    phone: text("phone"),
    line1: text("line1").notNull(),
    line2: text("line2"),
    city: text("city").notNull(),
    state: text("state"),
    postalCode: text("postal_code").notNull(),
    /** ISO 3166-1 alpha-2, upper-case. */
    country: text("country").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    accountFk(t, "buyer_addresses_account_fk"),
    index("buyer_addresses_account_idx").on(t.tenantId, t.storeId, t.accountId),
    uniqueIndex("buyer_addresses_one_default").on(t.accountId).where(sql`${t.isDefault}`),
    check("buyer_addresses_country_chk", sql`${t.country} ~ '^[A-Z]{2}$'`),
  ],
);

/** Which orders an account may see. One order belongs to at most one account. */
export const buyerOrderLinks = pgTable(
  "buyer_order_links",
  {
    orderId: uuid("order_id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    accountId: uuid("account_id").notNull(),
    /** signed_in: placed while signed in. verified_email: a guest order claimed after the email was verified. */
    source: text("source").$type<"signed_in" | "verified_email">().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    accountFk(t, "buyer_order_links_account_fk"),
    foreignKey({ name: "buyer_order_links_order_fk", columns: [t.tenantId, t.storeId, t.orderId], foreignColumns: [orders.tenantId, orders.storeId, orders.id] }).onDelete("cascade"),
    index("buyer_order_links_account_idx").on(t.tenantId, t.storeId, t.accountId, t.createdAt),
    check("buyer_order_links_source_chk", sql`${t.source} in ('signed_in','verified_email')`),
  ],
);

/** A buyer's request to cancel an order. The merchant decides; nothing is cancelled by the request itself. */
export const buyerCancelRequests = pgTable(
  "buyer_cancel_requests",
  {
    orderId: uuid("order_id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    accountId: uuid("account_id").notNull(),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [
    accountFk(t, "buyer_cancel_requests_account_fk"),
    foreignKey({ name: "buyer_cancel_requests_order_fk", columns: [t.tenantId, t.storeId, t.orderId], foreignColumns: [orders.tenantId, orders.storeId, orders.id] }).onDelete("cascade"),
    index("buyer_cancel_requests_store_idx").on(t.tenantId, t.storeId, t.createdAt),
  ],
);

export const wishlistItems = pgTable(
  "wishlist_items",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    accountId: uuid("account_id").notNull(),
    productId: uuid("product_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    accountFk(t, "wishlist_items_account_fk"),
    foreignKey({ name: "wishlist_items_product_fk", columns: [t.tenantId, t.storeId, t.productId], foreignColumns: [products.tenantId, products.storeId, products.id] }).onDelete("cascade"),
    unique("wishlist_items_account_product_key").on(t.accountId, t.productId),
    index("wishlist_items_account_idx").on(t.tenantId, t.storeId, t.accountId, t.createdAt),
  ],
);

export type ReviewStatus = "pending" | "approved" | "hidden";

/** Verified-purchase reviews: `order_id` is the delivered order that proves the purchase. */
export const productReviews = pgTable(
  "product_reviews",
  {
    id: id(),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    productId: uuid("product_id").notNull(),
    accountId: uuid("account_id").notNull(),
    orderId: uuid("order_id").notNull(),
    rating: integer("rating").notNull(),
    body: text("body").notNull().default(""),
    /** Public display name snapshot (first name + initial), never the email. */
    displayName: text("display_name").notNull(),
    status: text("status").$type<ReviewStatus>().notNull().default("pending"),
    moderatedByUserId: uuid("moderated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    moderatedAt: timestamp("moderated_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    accountFk(t, "product_reviews_account_fk"),
    foreignKey({ name: "product_reviews_product_fk", columns: [t.tenantId, t.storeId, t.productId], foreignColumns: [products.tenantId, products.storeId, products.id] }).onDelete("cascade"),
    foreignKey({ name: "product_reviews_order_fk", columns: [t.tenantId, t.storeId, t.orderId], foreignColumns: [orders.tenantId, orders.storeId, orders.id] }).onDelete("cascade"),
    unique("product_reviews_tenant_store_id_key").on(t.tenantId, t.storeId, t.id),
    unique("product_reviews_account_product_key").on(t.accountId, t.productId),
    index("product_reviews_product_idx").on(t.tenantId, t.storeId, t.productId, t.status, t.createdAt),
    index("product_reviews_store_status_idx").on(t.tenantId, t.storeId, t.status, t.createdAt),
    check("product_reviews_rating_chk", sql`${t.rating} between 1 and 5`),
    check("product_reviews_status_chk", sql`${t.status} in ('pending','approved','hidden')`),
  ],
);

export type BuyerAccount = typeof buyerAccounts.$inferSelect;
export type BuyerAddress = typeof buyerAddresses.$inferSelect;
export type ProductReview = typeof productReviews.$inferSelect;
