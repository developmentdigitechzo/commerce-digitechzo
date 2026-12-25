/**
 * Merchant Usage screen read model (cost plan Phase 3, read-only).
 *
 * Shows only what is really measured: counts read from source tables, exact intake counters and AI usage.
 * Storage is not measured today and says so. Limits come from `tenant_limits` (set by the platform side);
 * a missing row is reported as "No limit set by platform", never as an invented cap.
 * Limits only WARN. Nothing here blocks checkout, orders, catalogue or any core merchant action (rule 11).
 */
import { and, count, eq, gte, lt, ne, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import {
  aiTenantLimits,
  aiUsage,
  mediaAssets,
  memberships,
  products,
  stores,
  tenantLimits,
  usageCounters,
  type TenantLimitKey,
} from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { monthWindow } from "@/server/ai/service";

export type LimitState = "no_limit" | "ok" | "warning" | "reached";

export interface UsageRow {
  key: string;
  label: string;
  unit: string;
  /** Null = not measured (never shown as zero). */
  value: number | null;
  /** How the number was obtained. */
  source: string;
  limit: number | null;
  warnAtPct: number | null;
  state: LimitState;
  usedPct: number | null;
}

export interface AiUsageBlock {
  unitsThisMonth: number;
  requestsThisMonth: number;
  /** Estimates only (provider prices are configuration). Never presented as an invoice. */
  estimatedCost: { currency: string; micros: number }[];
  unpricedRequests: number;
  monthlyCap: number | null;
  alertThresholdPct: number;
  state: LimitState;
  usedPct: number | null;
}

export interface TenantUsage {
  now: Date;
  period: { start: Date; end: Date };
  rows: UsageRow[];
  ai: AiUsageBlock;
  /** Rows (and AI) that need a notice. */
  warnings: { label: string; state: "warning" | "reached" }[];
}

/** Pure: state of one measured value against its configured limit. */
export function limitState(value: number | null, limit: number | null, warnPct: number | null): { state: LimitState; usedPct: number | null } {
  if (limit === null) return { state: "no_limit", usedPct: null };
  if (value === null) return { state: "ok", usedPct: null };
  if (limit === 0) return { state: "reached", usedPct: null };
  const pct = (value / limit) * 100;
  const usedPct = Math.floor(pct);
  if (value >= limit) return { state: "reached", usedPct };
  if (warnPct !== null && pct >= warnPct) return { state: "warning", usedPct };
  return { state: "ok", usedPct };
}

const DEFS: { key: TenantLimitKey | "storage"; label: string; unit: string; source: string }[] = [
  { key: "stores", label: "Stores", unit: "stores", source: "counted from your stores" },
  { key: "products", label: "Products", unit: "products", source: "counted from your catalogue (archived not counted)" },
  { key: "staff_accounts", label: "Staff accounts", unit: "accounts", source: "counted from active team members" },
  { key: "orders_monthly", label: "Orders this month", unit: "orders", source: "exact counter at checkout (UTC month)" },
  { key: "events_monthly", label: "Events received this month", unit: "events", source: "exact counter at event intake (UTC month)" },
  { key: "storage", label: "File storage", unit: "bytes", source: "exact total of stored photo files" },
];

export async function getTenantUsage(db: Db, ctx: TenantContext, opts: { now?: Date } = {}): Promise<TenantUsage> {
  authorize(ctx, "usage.read");
  return computeTenantUsage(db, ctx.tenantId, opts.now ?? new Date());
}

/**
 * The same read model without a merchant context. ONLY for callers that have already authorized by another route
 * (the platform staff entitlements page, `platform-limits.ts`). Never call it from merchant-facing code.
 */
export async function computeTenantUsage(db: Db, tenantId: string, now: Date = new Date()): Promise<TenantUsage> {
  const t = tenantId;
  const period = monthWindow(now);
  const monthKey = now.toISOString().slice(0, 7);
  const monthFrom = `${monthKey}-01`;
  const monthTo = `${monthKey}-31`;

  const [[storeN], [productN], [staffN], [mediaN], counterRows, limitRows, [aiTotals], aiCosts, [aiLimit]] = await Promise.all([
    db.select({ n: count() }).from(stores).where(eq(stores.tenantId, t)),
    db.select({ n: count() }).from(products).where(and(eq(products.tenantId, t), ne(products.status, "archived"))),
    db.select({ n: count() }).from(memberships).where(and(eq(memberships.tenantId, t), eq(memberships.status, "active"))),
    db.select({ n: sql<string>`coalesce(sum(${mediaAssets.bytes}), 0)` }).from(mediaAssets).where(eq(mediaAssets.tenantId, t)),
    db
      .select({ metric: usageCounters.metric, q: sql<string>`sum(${usageCounters.quantity})` })
      .from(usageCounters)
      .where(
        and(
          eq(usageCounters.tenantId, t),
          sql`${usageCounters.metric} in ('orders_placed','events_received')`,
          gte(usageCounters.period, monthFrom),
          sql`${usageCounters.period} <= ${monthTo}`,
        ),
      )
      .groupBy(usageCounters.metric),
    db.select().from(tenantLimits).where(eq(tenantLimits.tenantId, t)),
    db
      .select({
        units: sql<string>`coalesce(sum(${aiUsage.inputUnits} + ${aiUsage.outputUnits}) filter (where ${aiUsage.status} = 'succeeded'), 0)`,
        requests: sql<number>`count(*) filter (where ${aiUsage.status} = 'succeeded')::int`,
        unpriced: sql<number>`count(*) filter (where ${aiUsage.status} = 'succeeded' and ${aiUsage.costEstimateMicros} is null)::int`,
      })
      .from(aiUsage)
      .where(and(eq(aiUsage.tenantId, t), gte(aiUsage.requestedAt, period.start), lt(aiUsage.requestedAt, period.end))),
    db
      .select({
        currency: sql<string>`${aiUsage.currency}`,
        micros: sql<string>`coalesce(sum(coalesce(${aiUsage.costActualMicros}, ${aiUsage.costEstimateMicros})), 0)`,
      })
      .from(aiUsage)
      .where(
        and(eq(aiUsage.tenantId, t), gte(aiUsage.requestedAt, period.start), lt(aiUsage.requestedAt, period.end), sql`${aiUsage.currency} is not null`, eq(aiUsage.status, "succeeded")),
      )
      .groupBy(aiUsage.currency),
    db.select().from(aiTenantLimits).where(eq(aiTenantLimits.tenantId, t)).limit(1),
  ]);

  const counter = (m: string) => Number(counterRows.find((r) => r.metric === m)?.q ?? 0);
  const values: Record<string, number | null> = {
    stores: Number(storeN?.n ?? 0),
    products: Number(productN?.n ?? 0),
    staff_accounts: Number(staffN?.n ?? 0),
    orders_monthly: counter("orders_placed"),
    events_monthly: counter("events_received"),
    storage: Number(mediaN?.n ?? 0),
  };
  const limits = new Map(limitRows.map((l) => [l.limitKey, l]));
  const rows: UsageRow[] = DEFS.map((d) => {
    const l = d.key === "storage" ? undefined : limits.get(d.key);
    const value = values[d.key] ?? null;
    const { state, usedPct } = limitState(value, l ? l.limitValue : null, l?.warnPct ?? null);
    return { key: d.key, label: d.label, unit: d.unit, value, source: d.source, limit: l ? l.limitValue : null, warnAtPct: l?.warnPct ?? null, state, usedPct };
  });

  const units = Number(aiTotals?.units ?? 0);
  const cap = aiLimit?.monthlyUnitCap ?? null;
  const alertPct = aiLimit?.alertThresholdPct ?? 80;
  const aiState = limitState(units, cap, alertPct);
  const ai: AiUsageBlock = {
    unitsThisMonth: units,
    requestsThisMonth: Number(aiTotals?.requests ?? 0),
    estimatedCost: aiCosts.map((c) => ({ currency: c.currency, micros: Number(c.micros) })),
    unpricedRequests: Number(aiTotals?.unpriced ?? 0),
    monthlyCap: cap,
    alertThresholdPct: alertPct,
    state: aiState.state,
    usedPct: aiState.usedPct,
  };

  const warnings: TenantUsage["warnings"] = [];
  for (const r of rows) if (r.state === "warning" || r.state === "reached") warnings.push({ label: r.label, state: r.state });
  if (ai.state === "warning" || ai.state === "reached") warnings.push({ label: "AI usage", state: ai.state });
  return { now, period, rows, ai, warnings };
}
