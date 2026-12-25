/**
 * Read-only store insights used by the assistant (and any future dashboard): order counts for a period
 * and the low-stock list. Same rules as every module: authorize first, the store is resolved through the
 * tenant-scoped lookup (another tenant's id is `not_found`), every query filters by tenant AND store.
 * Numbers are counts and sums of saved orders only; nothing is estimated.
 */
import { and, asc, eq, gte, isNull, lt, lte, ne, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { inventoryLevels, orders, products, variants } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { LOW_STOCK_THRESHOLD } from "@/lib/catalogue-status";
import { DomainError } from "./errors";
import { merchantNativeStore } from "./order-core";

export const INSIGHT_PERIODS = ["today", "yesterday", "7d", "30d"] as const;
export type InsightPeriod = (typeof INSIGHT_PERIODS)[number];

/**
 * The instant at which the calendar day containing `at` began in `timeZone` (falls back to UTC for a bad zone).
 * Searches for the first second that carries the same local date, so days that start at 01:00 (a daylight-saving
 * change at midnight) and days of 23 or 25 hours are all exact.
 */
export function startOfDayInZone(at: Date, timeZone: string | null | undefined): Date {
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" });
  } catch {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" });
  }
  let hi = Math.floor(at.getTime() / 1000); // on the target day
  let lo = hi - 26 * 3600; // always on an earlier day
  const target = f.format(hi * 1000);
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (f.format(mid * 1000) === target) hi = mid;
    else lo = mid;
  }
  return new Date(hi * 1000);
}

export function periodWindow(period: InsightPeriod, now: Date, timeZone: string | null | undefined): { from: Date; to: Date } {
  const today = startOfDayInZone(now, timeZone);
  if (period === "today") return { from: today, to: now };
  if (period === "yesterday") return { from: startOfDayInZone(new Date(today.getTime() - 3_600_000), timeZone), to: today };
  const days = period === "7d" ? 7 : 30;
  // "Last 7 days" = today plus the six calendar days before it, in the store's time zone.
  return { from: startOfDayInZone(new Date(today.getTime() - (days - 1) * 86_400_000 + 3_600_000), timeZone), to: now };
}

export interface OrdersSummary {
  period: InsightPeriod;
  from: Date;
  to: Date;
  timeZone: string;
  /** All orders placed in the period, cancelled ones included. */
  total: number;
  byStatus: Record<string, number>;
  /** Per currency: orders that are not cancelled and the sum of their totals. Never mixed across currencies. */
  byCurrency: { currency: string; orders: number; valueMinor: number }[];
}

export async function summarizeOrders(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  opts: { period: InsightPeriod; now?: Date },
): Promise<OrdersSummary> {
  authorize(ctx, "orders.read");
  const store = await merchantNativeStore(db, ctx, storeId);
  if (!(INSIGHT_PERIODS as readonly string[]).includes(opts.period)) throw new DomainError("validation", "Choose today, yesterday, 7 days or 30 days.");
  const now = opts.now ?? new Date();
  const { from, to } = periodWindow(opts.period, now, store.timezone);
  const scope = and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, store.id), gte(orders.placedAt, from), opts.period === "yesterday" ? lt(orders.placedAt, to) : lte(orders.placedAt, to));
  const statusRows = await db
    .select({ status: orders.status, n: sql<number>`count(*)::int` })
    .from(orders)
    .where(scope)
    .groupBy(orders.status);
  const currencyRows = await db
    .select({ currency: orders.currency, n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(${orders.totalMinor}), 0)::float8` })
    .from(orders)
    .where(and(scope, ne(orders.status, "cancelled")))
    .groupBy(orders.currency)
    .orderBy(asc(orders.currency));
  const byStatus: Record<string, number> = {};
  let total = 0;
  for (const r of statusRows) {
    byStatus[r.status] = Number(r.n);
    total += Number(r.n);
  }
  return {
    period: opts.period,
    from,
    to,
    timeZone: store.timezone || "UTC",
    total,
    byStatus,
    byCurrency: currencyRows.map((r) => ({ currency: r.currency, orders: Number(r.n), valueMinor: Number(r.value) })),
  };
}

export interface LowStockRow {
  productId: string;
  productName: string;
  variantId: string;
  sku: string;
  variantTitle: string;
  onHand: number;
}

/** Tracked, non-archived variants of non-archived products at or below the threshold, emptiest first. Bounded. */
export async function listLowStock(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  opts: { threshold?: number; limit?: number } = {},
): Promise<{ rows: LowStockRow[]; threshold: number; truncated: boolean }> {
  authorize(ctx, "catalogue.read");
  const store = await merchantNativeStore(db, ctx, storeId);
  const threshold = Math.min(Math.max(Math.trunc(opts.threshold ?? LOW_STOCK_THRESHOLD), 0), 1000);
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
  const rows = await db
    .select({ productId: products.id, productName: products.name, variantId: variants.id, sku: variants.sku, variantTitle: variants.title, onHand: inventoryLevels.onHand })
    .from(variants)
    .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
    .innerJoin(inventoryLevels, and(eq(inventoryLevels.tenantId, variants.tenantId), eq(inventoryLevels.storeId, variants.storeId), eq(inventoryLevels.variantId, variants.id)))
    .where(
      and(
        eq(variants.tenantId, ctx.tenantId),
        eq(variants.storeId, store.id),
        isNull(variants.archivedAt),
        eq(variants.trackStock, true),
        ne(products.status, "archived"),
        lte(inventoryLevels.onHand, threshold),
      ),
    )
    .orderBy(asc(inventoryLevels.onHand), asc(products.name), asc(variants.sku))
    .limit(limit + 1);
  return { rows: rows.slice(0, limit), threshold, truncated: rows.length > limit };
}
