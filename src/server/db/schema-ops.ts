/**
 * Platform operations tables (not tenant data).
 *
 * `rate_limit_buckets` backs the shared (multi-instance) rate limiter selected with RATE_LIMIT_STORE=database.
 * One row per (limiter, key); rows are pruned once the bucket would be full again, so storage is bounded
 * by the number of keys active in the last refill window. It holds no tenant data: keys are IPs, API-key
 * ids or hashed identifiers chosen by the caller.
 */
import { doublePrecision, index, pgTable, text, timestamp, boolean } from "drizzle-orm/pg-core";

export const rateLimitBuckets = pgTable(
  "rate_limit_buckets",
  {
    /** `<limiter name>:<key>`; keys longer than 120 chars are hashed by the caller. */
    key: text("key").primaryKey(),
    tokens: doublePrecision("tokens").notNull(),
    /** Outcome of the most recent take (read back by the same statement that wrote it). */
    lastAllowed: boolean("last_allowed").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    /** When the bucket is full again; rows past this moment are equivalent to no row and can be pruned. */
    fullAt: timestamp("full_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("rate_limit_buckets_full_at_idx").on(t.fullAt)],
);
