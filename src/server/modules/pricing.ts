/**
 * Public price book reads + system-level writes.
 *
 * Writes are NOT exposed to merchants: there is no platform-admin role yet (open founder decision),
 * so `upsertPlatformPrice` is a system function used by seeds/ops scripts and tests only.
 * Nothing here invents a price or converts currencies: a price exists only if a person entered it
 * for that exact currency and it is approved.
 */
import { and, asc, eq, lte } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { platformPrices } from "@/server/db/schema";
import { DomainError } from "./errors";
import { isSupportedCurrency } from "@/lib/locale-options";
import { formatMinor } from "@/lib/money";

export interface PublicPrice {
  planKey: string;
  planName: string;
  billingPeriod: "month" | "year";
  currency: string;
  amountMinor: number;
  display: string;
}

export interface PricingView {
  /** Currency actually shown. Equals the request only when approved prices exist for it. */
  currency: string;
  requestedCurrency: string;
  /** True when the requested currency has no approved prices and we show another one instead. */
  usedFallback: boolean;
  prices: PublicPrice[];
  /** Currencies that have at least one approved price, for the selector. */
  availableCurrencies: string[];
  /** Plans that have an approved price in another currency but not in the one shown. */
  missingPlans: string[];
}

async function approvedRows(db: Db, now: Date) {
  return db
    .select()
    .from(platformPrices)
    .where(and(eq(platformPrices.status, "approved"), lte(platformPrices.effectiveFrom, now)))
    .orderBy(asc(platformPrices.planName), asc(platformPrices.billingPeriod));
}

/**
 * Prices to show a visitor. If the visitor's currency has no approved entries, falls back to
 * `fallbackCurrency` (when it has some) and says so, rather than silently converting.
 */
export async function getPricingView(
  db: Db,
  requestedCurrency: string,
  opts: { fallbackCurrency?: string; now?: Date } = {},
): Promise<PricingView> {
  const rows = await approvedRows(db, opts.now ?? new Date());
  const available = Array.from(new Set(rows.map((r) => r.currency))).sort();
  const fallback = opts.fallbackCurrency ?? "USD";
  let shown = requestedCurrency;
  if (!available.includes(shown)) shown = available.includes(fallback) ? fallback : (available[0] ?? requestedCurrency);
  const prices = rows
    .filter((r) => r.currency === shown)
    .map<PublicPrice>((r) => ({
      planKey: r.planKey,
      planName: r.planName,
      billingPeriod: r.billingPeriod as "month" | "year",
      currency: r.currency,
      amountMinor: r.amountMinor,
      display: formatMinor(r.amountMinor, r.currency),
    }));
  const shownKeys = new Set(prices.map((p) => p.planKey));
  const missingPlans = Array.from(new Map(rows.filter((r) => !shownKeys.has(r.planKey)).map((r) => [r.planKey, r.planName])).values());
  return {
    missingPlans,
    currency: shown,
    requestedCurrency,
    usedFallback: prices.length > 0 && shown !== requestedCurrency,
    prices,
    availableCurrencies: available,
  };
}

export interface PriceInput {
  planKey: string;
  planName: string;
  billingPeriod: "month" | "year";
  currency: string;
  amountMinor: number;
  status: "draft" | "approved" | "retired";
  effectiveFrom?: Date | null;
  approvedBy?: string | null;
}

/** System-level upsert (no tenant context by design). Approved prices must name who approved them. */
export async function upsertPlatformPrice(db: Db, input: PriceInput): Promise<void> {
  if (!/^[a-z0-9][a-z0-9_-]{1,40}$/.test(input.planKey)) throw new DomainError("validation", "Plan key must be lowercase letters, digits, - or _.");
  if (!input.planName.trim() || input.planName.length > 80) throw new DomainError("validation", "Plan name is required (max 80 characters).");
  if (!isSupportedCurrency(input.currency)) throw new DomainError("validation", "Unsupported currency.");
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 0 || input.amountMinor > 2_000_000_000) {
    throw new DomainError("validation", "Amount must be a whole number of minor units between 0 and 2,000,000,000.");
  }
  if (input.status === "approved" && (!input.approvedBy?.trim() || !input.effectiveFrom)) {
    throw new DomainError("validation", "An approved price needs an approver and an effective date.");
  }
  const values = {
    planKey: input.planKey,
    planName: input.planName.trim(),
    billingPeriod: input.billingPeriod,
    currency: input.currency,
    amountMinor: input.amountMinor,
    status: input.status,
    effectiveFrom: input.effectiveFrom ?? null,
    approvedBy: input.approvedBy ?? null,
    updatedAt: new Date(),
  };
  await db
    .insert(platformPrices)
    .values(values)
    .onConflictDoUpdate({
      target: [platformPrices.planKey, platformPrices.billingPeriod, platformPrices.currency],
      set: values,
    });
}
