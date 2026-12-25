/**
 * Tenant usage measurement service (cost plan §5).
 *
 * - `bumpCounter` is an internal system helper (no user context): call it inside the same
 *   transaction as the business write it measures, so counters match committed data.
 * - `recordUsage` writes an idempotent ledger row and bumps the counter exactly once per key.
 * - `reconcileStoreCatalogue` recounts gauges from source tables (accuracy: reconciled).
 * - `getUsageOverview` is the tenant-scoped read used by merchant screens.
 * Usage never blocks anything here: enforcement is a separate, later phase.
 */
import { and, count, eq, gte, isNull, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { products, stores, usageCounters, usageRecords, variants } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { DomainError } from "./errors";

export type UsageAccuracy = "exact" | "estimated" | "reconciled";
export type MetricKind = "cumulative" | "gauge";

export interface MetricDef {
  kind: MetricKind;
  unit: string;
  label: string;
  /** Where the number comes from, shown next to the value. */
  source: string;
  /** Who may write it: the intake path (one bump per committed row) or trusted workers via recordUsage. */
  ingestVia: "intake" | "record" | "reconcile";
}

/** Bounded metric vocabulary: free-form names would let cardinality grow without limit. */
export const USAGE_METRICS = {
  events_received: { kind: "cumulative", unit: "events", label: "Events received", source: "event intake", ingestVia: "intake" },
  catalogue_products: { kind: "gauge", unit: "products", label: "Products (not archived)", source: "catalogue recount", ingestVia: "reconcile" },
  catalogue_variants: { kind: "gauge", unit: "variants", label: "Variants (not archived, in non-archived products)", source: "catalogue recount", ingestVia: "reconcile" },
  orders_placed: { kind: "cumulative", unit: "orders", label: "Orders placed", source: "native checkout", ingestVia: "intake" },
  media_storage_bytes: { kind: "gauge", unit: "bytes", label: "Photo storage", source: "media library", ingestVia: "reconcile" },
  job_runtime_ms: { kind: "cumulative", unit: "ms", label: "Background job runtime", source: "worker instrumentation", ingestVia: "record" },
} as const satisfies Record<string, MetricDef>;
export type UsageMetric = keyof typeof USAGE_METRICS;

type Exec = Pick<Db, "insert" | "select" | "update" | "delete">;

export const GAUGE_PERIOD = "current";
export function dayPeriod(now: Date): string {
  return now.toISOString().slice(0, 10);
}
export function periodFor(metric: UsageMetric, now: Date): string {
  return USAGE_METRICS[metric].kind === "gauge" ? GAUGE_PERIOD : dayPeriod(now);
}

const MAX_QUANTITY = 1_000_000_000_000;

/** Atomic upsert-add; safe under concurrency (single statement). Cumulative metrics only. */
export async function bumpCounter(
  db: Exec,
  input: { tenantId: string; storeId: string; metric: UsageMetric; delta: number; source?: string; accuracy?: UsageAccuracy; now?: Date },
): Promise<void> {
  const def = USAGE_METRICS[input.metric];
  if (def.kind !== "cumulative") throw new DomainError("validation", "Gauge metrics are set by reconciliation, not incremented.");
  if (!Number.isSafeInteger(input.delta) || input.delta < 0 || input.delta > MAX_QUANTITY) {
    throw new DomainError("validation", "Usage delta must be a non-negative integer.");
  }
  if (input.delta === 0) return;
  const now = input.now ?? new Date();
  await db
    .insert(usageCounters)
    .values({
      tenantId: input.tenantId,
      storeId: input.storeId,
      metric: input.metric,
      period: dayPeriod(now),
      quantity: input.delta,
      accuracy: input.accuracy ?? "exact",
      source: input.source ?? def.source,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [usageCounters.tenantId, usageCounters.storeId, usageCounters.metric, usageCounters.period],
      set: {
        quantity: sql`${usageCounters.quantity} + ${input.delta}`,
        // An estimate mixed into an exact counter makes the total an estimate.
        accuracy: input.accuracy === "estimated" ? sql`'estimated'::usage_accuracy` : usageCounters.accuracy,
        updatedAt: now,
      },
    });
}

const recordSchema = z.object({
  tenantId: z.string().uuid(),
  storeId: z.string().uuid(),
  metric: z.enum(Object.keys(USAGE_METRICS) as [UsageMetric, ...UsageMetric[]]),
  quantity: z.number().int().min(0).max(MAX_QUANTITY),
  windowStart: z.date(),
  windowEnd: z.date(),
  source: z.string().trim().min(1).max(80),
  accuracy: z.enum(["exact", "estimated", "reconciled"]),
  idempotencyKey: z.string().trim().min(1).max(200),
});
export type RecordUsageInput = z.input<typeof recordSchema>;

/**
 * Idempotent measurement write for trusted server code (workers, scans). Returns whether this call
 * counted; a replay of the same key returns false and changes nothing.
 */
export async function recordUsage(db: Db, input: RecordUsageInput): Promise<{ recorded: boolean }> {
  const parsed = recordSchema.safeParse(input);
  if (!parsed.success) throw new DomainError("validation", "Invalid usage record.");
  const v = parsed.data;
  const now = Date.now();
  const valid = (d: Date) => Number.isFinite(d.getTime()) && d.getUTCFullYear() >= 2020 && d.getUTCFullYear() <= 2100;
  if (!valid(v.windowStart) || !valid(v.windowEnd)) throw new DomainError("validation", "Usage window is out of range.");
  if (v.windowEnd < v.windowStart) throw new DomainError("validation", "Usage window ends before it starts.");
  if (v.windowEnd.getTime() > now + 5 * 60_000) throw new DomainError("validation", "Usage window is in the future.");
  // One window = one UTC day bucket, so a window can never be split or land on the wrong day.
  const lastMs = new Date(Math.max(v.windowStart.getTime(), v.windowEnd.getTime() - 1));
  if (dayPeriod(lastMs) !== dayPeriod(v.windowStart)) {
    throw new DomainError("validation", "A usage window must stay inside one UTC day.");
  }
  if (USAGE_METRICS[v.metric].ingestVia !== "record") {
    throw new DomainError("validation", "This metric is not written through recordUsage.");
  }
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(usageRecords)
      .values({
        tenantId: v.tenantId,
        storeId: v.storeId,
        metric: v.metric,
        quantity: v.quantity,
        unit: USAGE_METRICS[v.metric].unit,
        windowStart: v.windowStart,
        windowEnd: v.windowEnd,
        source: v.source,
        accuracy: v.accuracy,
        idempotencyKey: v.idempotencyKey,
      })
      .onConflictDoNothing({ target: [usageRecords.tenantId, usageRecords.storeId, usageRecords.metric, usageRecords.idempotencyKey] })
      .returning({ id: usageRecords.id });
    if (inserted.length === 0) return { recorded: false };
    await bumpCounter(tx as unknown as Db, {
      tenantId: v.tenantId,
      storeId: v.storeId,
      metric: v.metric,
      delta: v.quantity,
      source: v.source,
      accuracy: v.accuracy,
      now: v.windowStart,
    });
    return { recorded: true };
  });
}

async function setGauge(
  db: Exec,
  tenantId: string,
  storeId: string,
  metric: UsageMetric,
  quantity: number,
  now: Date,
): Promise<void> {
  await db
    .insert(usageCounters)
    .values({ tenantId, storeId, metric, period: GAUGE_PERIOD, quantity, accuracy: "reconciled", source: USAGE_METRICS[metric].source, updatedAt: now })
    .onConflictDoUpdate({
      target: [usageCounters.tenantId, usageCounters.storeId, usageCounters.metric, usageCounters.period],
      set: { quantity, accuracy: "reconciled", source: USAGE_METRICS[metric].source, updatedAt: now },
    });
}

/** System-level recount (scheduler); no user context. Counts only rows owned by (tenant, store). */
export async function reconcileCatalogueForStore(
  db: Db,
  tenantId: string,
  storeId: string,
  now = new Date(),
): Promise<{ products: number; variants: number }> {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select({ n: count() })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), eq(products.storeId, storeId), ne(products.status, "archived")));
    const [v] = await tx
      .select({ n: count() })
      .from(variants)
      .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
      .where(
        and(eq(variants.tenantId, tenantId), eq(variants.storeId, storeId), isNull(variants.archivedAt), ne(products.status, "archived")),
      );
    const result = { products: Number(p?.n ?? 0), variants: Number(v?.n ?? 0) };
    await setGauge(tx as unknown as Db, tenantId, storeId, "catalogue_products", result.products, now);
    await setGauge(tx as unknown as Db, tenantId, storeId, "catalogue_variants", result.variants, now);
    return result;
  });
}

async function requireStore(db: Db, ctx: TenantContext, storeId: string) {
  const [s] = await db
    .select({ id: stores.id })
    .from(stores)
    .where(and(eq(stores.id, storeId), eq(stores.tenantId, ctx.tenantId)))
    .limit(1);
  // Another tenant's store looks exactly like a missing one.
  if (!s) throw new DomainError("not_found", "Store not found.");
}

/** Merchant-triggered recount of one store's catalogue gauges. */
export async function reconcileStoreUsage(db: Db, ctx: TenantContext, storeId: string, now = new Date()) {
  authorize(ctx, "usage.manage");
  await requireStore(db, ctx, storeId);
  return reconcileCatalogueForStore(db, ctx.tenantId, storeId, now);
}

/**
 * Bounded sweep for a scheduler: recounts up to `limit` stores that have never been reconciled or
 * were reconciled longest ago. Never scans the whole table in one call.
 */
export async function reconcileStaleStores(
  db: Db,
  opts: { limit?: number; now?: Date; /** Only stores never reconciled or last reconciled before this instant. */ olderThan?: Date } = {},
): Promise<number> {
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100);
  const now = opts.now ?? new Date();
  const rows = await db
    .select({ tenantId: stores.tenantId, id: stores.id })
    .from(stores)
    .leftJoin(
      usageCounters,
      and(
        eq(usageCounters.tenantId, stores.tenantId),
        eq(usageCounters.storeId, stores.id),
        eq(usageCounters.metric, "catalogue_products"),
        eq(usageCounters.period, GAUGE_PERIOD),
      ),
    )
    .where(
      and(
        eq(stores.mode, "native"),
        opts.olderThan ? sql`(${usageCounters.updatedAt} is null or ${usageCounters.updatedAt} < ${opts.olderThan.toISOString()}::timestamptz)` : undefined,
      ),
    )
    .orderBy(sql`${usageCounters.updatedAt} asc nulls first`, stores.id)
    .limit(limit);
  for (const r of rows) await reconcileCatalogueForStore(db, r.tenantId, r.id, now);
  return rows.length;
}

export interface UsageLine {
  metric: UsageMetric;
  label: string;
  unit: string;
  kind: MetricKind;
  /** null = never measured (not zero, not estimated). */
  quantity: number | null;
  accuracy: UsageAccuracy | null;
  measured: boolean;
  source: string;
  /** Window the number covers: gauges are "as of" a time, cumulative values cover the day range. */
  windowStart: string | null;
  windowEnd: string;
  asOf: string | null;
}

/** Tenant-scoped usage for one store: cumulative metrics over the last `days`, gauges as of now. */
export async function getUsageOverview(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  opts: { days?: number; now?: Date } = {},
): Promise<{ storeId: string; days: number; lines: UsageLine[] }> {
  authorize(ctx, "usage.read");
  await requireStore(db, ctx, storeId);
  const requested = Number.isFinite(opts.days) ? Math.trunc(opts.days as number) : 30;
  const days = Math.min(Math.max(requested, 1), 366);
  const now = opts.now ?? new Date();
  const from = new Date(now.getTime() - (days - 1) * 86_400_000);
  const fromPeriod = dayPeriod(from);

  const rows = await db
    .select()
    .from(usageCounters)
    .where(
      and(
        eq(usageCounters.tenantId, ctx.tenantId),
        eq(usageCounters.storeId, storeId),
        or(eq(usageCounters.period, GAUGE_PERIOD), and(gte(usageCounters.period, fromPeriod), lte(usageCounters.period, dayPeriod(now)))),
      ),
    )
    .limit(5000);

  const lines: UsageLine[] = [];
  for (const metric of Object.keys(USAGE_METRICS) as UsageMetric[]) {
    const def = USAGE_METRICS[metric];
    const mine = rows.filter((r) => r.metric === metric);
    if (def.kind === "gauge") {
      const row = mine.find((r) => r.period === GAUGE_PERIOD);
      lines.push({
        metric, label: def.label, unit: def.unit, kind: def.kind,
        // Never measured => null, not a confident zero and not an "estimate".
        quantity: row ? row.quantity : null,
        accuracy: row ? row.accuracy : null,
        measured: Boolean(row),
        source: row ? row.source : "not measured yet",
        windowStart: null,
        windowEnd: now.toISOString(),
        asOf: row ? row.updatedAt.toISOString() : null,
      });
    } else {
      const inWindow = mine.filter((r) => r.period !== GAUGE_PERIOD && r.period >= fromPeriod && r.period <= dayPeriod(now));
      const accuracy: UsageAccuracy = inWindow.some((r) => r.accuracy === "estimated")
        ? "estimated"
        : inWindow.some((r) => r.accuracy === "reconciled")
          ? "reconciled"
          : "exact";
      // Counters bumped by the platform itself ("intake") are exact: no rows simply means none happened.
      // Recorded/reconciled metrics with no rows were never measured: say so instead of showing a confident zero.
      const measured = def.ingestVia === "intake" || inWindow.length > 0;
      lines.push({
        metric, label: def.label, unit: def.unit, kind: def.kind,
        quantity: measured ? inWindow.reduce((s, r) => s + r.quantity, 0) : null,
        accuracy: measured ? accuracy : null,
        measured,
        source: measured ? def.source : "not measured yet",
        windowStart: `${fromPeriod}T00:00:00.000Z`, windowEnd: now.toISOString(), asOf: null,
      });
    }
  }
  return { storeId, days, lines };
}
