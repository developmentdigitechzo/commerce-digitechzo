/**
 * Platform price book: what DigiTechzo charges merchants, per plan and per currency.
 *
 * Deliberately EMPTY until the founder approves prices. Prices are fixed regional amounts per
 * currency (not live FX conversion), so a merchant in India sees an INR price the founder chose.
 * Only `approved` rows with an effective date in the past are ever shown publicly.
 */
import { sql } from "drizzle-orm";
import { check, index, integer, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

export const priceStatusEnum = pgEnum("price_status", ["draft", "approved", "retired"]);

export const platformPrices = pgTable(
  "platform_prices",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    planKey: text("plan_key").notNull(),
    planName: text("plan_name").notNull(),
    billingPeriod: text("billing_period").notNull().default("month"),
    currency: text("currency").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    status: priceStatusEnum("status").notNull().default("draft"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }),
    approvedBy: text("approved_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("platform_prices_plan_period_currency_key").on(t.planKey, t.billingPeriod, t.currency),
    index("platform_prices_status_idx").on(t.status, t.currency),
    check("platform_prices_amount_ck", sql`${t.amountMinor} >= 0`),
    check("platform_prices_period_ck", sql`${t.billingPeriod} in ('month','year')`),
    check("platform_prices_currency_ck", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);
