/**
 * Custom domains (Growth Studio phase A). Every row carries tenant_id + store_id with the composite FK to
 * stores(tenant_id, id). Publish/unpublish reuses the store status machine (`stores.status`), no extra table.
 *
 * The platform subdomain (`<slug>.<STORE_ROOT_DOMAIN>`) is derived from `stores.slug`, never stored here,
 * so it cannot go stale. `kind` therefore only ever holds `custom` today; the value `platform_subdomain`
 * is reserved for a future hosting provider that issues per-store hostnames.
 */
import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, foreignKey, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { stores } from "./schema";

export const DOMAIN_KINDS = ["platform_subdomain", "custom"] as const;
export const DNS_STATUSES = ["not_checked", "pending", "verified", "failed"] as const;
export const SSL_STATUSES = ["not_started", "pending", "active", "failed", "unknown"] as const;
export type DomainKind = (typeof DOMAIN_KINDS)[number];
export type DnsStatus = (typeof DNS_STATUSES)[number];
export type SslStatus = (typeof SSL_STATUSES)[number];

const storeFk = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }, name: string) =>
  foreignKey({ name, columns: [t.tenantId, t.storeId], foreignColumns: [stores.tenantId, stores.id] }).onDelete("cascade");

export const storeDomains = pgTable(
  "store_domains",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: uuid("tenant_id").notNull(),
    storeId: uuid("store_id").notNull(),
    /**
     * Lowercase ASCII (punycode for international names). Unique per store; globally unique only among VERIFIED rows
     * (partial index), so an unproven claim can never block the real owner.
     */
    hostname: text("hostname").notNull(),
    kind: text("kind").$type<DomainKind>().notNull().default("custom"),
    /** Random value the merchant publishes in a DNS TXT record to prove ownership. Not a secret. */
    verificationToken: text("verification_token").notNull(),
    dnsStatus: text("dns_status").$type<DnsStatus>().notNull().default("not_checked"),
    sslStatus: text("ssl_status").$type<SslStatus>().notNull().default("not_started"),
    isPrimary: boolean("is_primary").notNull().default(false),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    /** Last time the ownership TXT record was actually seen. Null until first verified. */
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    /** Consecutive re-checks of a verified domain that found the record gone. At 3 the domain is downgraded. */
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    storeFk(t, "store_domains_store_fk"),
    // One row per (store, hostname); the same hostname may be CLAIMED by several stores, but verified by only one.
    unique("store_domains_store_hostname_key").on(t.storeId, t.hostname),
    uniqueIndex("store_domains_verified_hostname_idx").on(t.hostname).where(sql`${t.dnsStatus} = 'verified'`),
    index("store_domains_hostname_idx").on(t.hostname),
    index("store_domains_store_idx").on(t.tenantId, t.storeId),
    // At most one primary custom domain per store.
    uniqueIndex("store_domains_one_primary_idx").on(t.storeId).where(sql`${t.isPrimary}`),
  ],
);

export type StoreDomain = typeof storeDomains.$inferSelect;
