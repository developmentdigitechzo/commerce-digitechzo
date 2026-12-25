/**
 * Worker tick: ONE bounded pass of background work. Pure with respect to process state (no timers,
 * no globals), so it can be called by `npm run worker` (loop), by the authenticated internal route
 * (external cron / hosting scheduler) or by tests. Never use setInterval inside the Next server: two
 * servers would each run their own timer. Safety against several callers comes from the database:
 *   - runs are claimed with FOR UPDATE SKIP LOCKED + a lease token (automation-engine.ts);
 *   - the stale-store reconcile slot is claimed with a single atomic upsert;
 *   - every send carries an idempotency key, so a reclaimed lease cannot double-send.
 * Bounds: max runs, max wall time, per-tenant share per tick, per-run timeout, per-send timeout.
 */
import { safeErrorSummary } from "@/server/logging";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { sweepStaleReservations } from "@/server/ai/service";
import { workerState } from "@/server/db/schema";
import { processDueRuns, type JobFinishedEvent, type ProcessSummary } from "@/server/modules/automation-engine";
import { reverifyDueDomains, type DnsResolver, type ReverifySummary } from "@/server/modules/domains";
import { expireUnpaidOrders, EXPIRY_LIMITS, type ExpirySummary } from "@/server/modules/order-expiry";
import { drainEmailOutbox, type DrainSummary } from "@/server/modules/email-outbox";
import type { MessageSender } from "@/server/modules/message-sender";
import { dayPeriod, reconcileStaleStores, recordUsage } from "@/server/modules/usage";
import { processWooImports, type ConnectorDeps, type StepOutcome } from "@/server/modules/woocommerce";

export const WORKER_STATE_KEY = "automation";
export const TICK_DEFAULTS = {
  maxRuns: 25,
  maxRunsCap: 200,
  maxRuntimeMs: 20_000,
  maxRuntimeCapMs: 55_000,
  perTenantTickLimit: 5,
  chunkSize: 5,
  reconcileEveryMs: 15 * 60_000,
  reconcileLimit: 25,
  /** Domain re-verification runs inside a tick only when a limit is passed (see `reverifyDomainsLimit`). Callers read it from the env. */
  reverifyDomainsLimitCap: 50,
  /** Default batch when DOMAIN_REVERIFY_LIMIT is unset. Set DOMAIN_REVERIFY_LIMIT=0 to turn re-checks off. */
  reverifyDomainsLimitDefault: 20,
} as const;

export interface WorkerTickOptions {
  /** Business "now" for due-time and quiet-hours decisions (tests). Default: the real clock. */
  now?: Date;
  /** Real clock in epoch ms for budgets and durations (tests). */
  clock?: () => number;
  maxRuns?: number;
  maxRuntimeMs?: number;
  perTenantTickLimit?: number;
  chunkSize?: number;
  leaseMs?: number;
  runTimeoutMs?: number;
  sendTimeoutMs?: number;
  backoffBaseMs?: number;
  sender?: MessageSender;
  workerId?: string;
  reconcileEveryMs?: number;
  reconcileLimit?: number;
  /**
   * Re-check at most this many verified custom domains (not checked in 24h) per tick. 0 / undefined = step disabled.
   * Each check is a DNS lookup, so the batch is small and stops at the tick's time budget.
   */
  reverifyDomainsLimit?: number;
  /** DNS resolver for the step above (tests inject a fake). */
  dnsResolver?: DnsResolver;
  /** Cancel at most this many unpaid online orders past their payment window per tick (default 25, 0 = step off). */
  expireOrdersLimit?: number;
  /** Platform default payment window in minutes for stores without their own (default: ORDER_PAYMENT_EXPIRY_MINUTES or 30). */
  paymentWindowMinutes?: number;
  /** Account emails (invitations, password reset, verification) sent per tick. Default 20, 0 = step off, max 100. */
  emailDrainLimit?: number;
  /** Email provider override (tests). Default: resolved from EMAIL_PROVIDER. */
  emailProvider?: import("@/server/email/types").EmailProvider;
  /** Store-connector import jobs advanced per tick (one bounded step each). Default 3, 0 = step disabled. */
  connectorImportLimit?: number;
  /** Connector network dependencies (tests inject a fake WooCommerce). */
  connectorDeps?: ConnectorDeps;
}

/** Reads the optional env switch for callers (worker process, cron route). Not read inside the tick itself. */
export function reverifyLimitFromEnv(env: Record<string, string | undefined> = process.env): number {
  const raw = (env.DOMAIN_REVERIFY_LIMIT ?? "").trim();
  // Unset / empty = a small default (a stale ownership claim must be able to lapse); an explicit 0 turns the step off.
  if (raw === "") return TICK_DEFAULTS.reverifyDomainsLimitDefault;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.trunc(n), TICK_DEFAULTS.reverifyDomainsLimitCap) : 0;
}

export interface WorkerTickResult {
  startedAt: string;
  durationMs: number;
  /** True when the wall-time budget ended the tick (more work may be due). */
  timeBudgetReached: boolean;
  runs: ProcessSummary;
  /** null = the reconcile was not due (or another worker holds this cadence slot). */
  reconciledStores: number | null;
  reconcileFailed: boolean;
  /** null = the step is disabled (no limit given) or the time budget was already used up. */
  reverifiedDomains: ReverifySummary | null;
  /** null = the step is off or the time budget was already used up. */
  expiredOrders: ExpirySummary | null;
  /** null = step off or the time budget was already used up. */
  emailOutbox?: DrainSummary | null;
  /** null = no time left or step disabled. */
  connectorImports: { claimed: number; outcomes: StepOutcome[] } | null;
}

function clamp(n: number | undefined, def: number, min: number, max: number): number {
  const v = Number.isFinite(n) ? Math.trunc(n as number) : def;
  return Math.min(Math.max(v, min), max);
}

/** Writes the measured runtime of one job into the idempotent usage ledger (never throws). */
async function recordJobRuntime(db: Db, e: JobFinishedEvent): Promise<void> {
  if (!e.storeId) return;
  try {
    const end = new Date(e.endedAtMs);
    let start = new Date(e.startedAtMs);
    // A usage window must sit inside one UTC day: clamp a job that straddled midnight to its last day.
    if (dayPeriod(start) !== dayPeriod(end)) start = new Date(`${dayPeriod(end)}T00:00:00.000Z`);
    await recordUsage(db, {
      tenantId: e.tenantId,
      storeId: e.storeId,
      metric: "job_runtime_ms",
      quantity: Math.max(1, Math.round(e.endedAtMs - e.startedAtMs)),
      windowStart: start,
      windowEnd: end,
      source: "automation worker",
      accuracy: "exact",
      // The lease token is unique per claim: replaying this write never double counts.
      idempotencyKey: `automation.run:${e.operationId}:${e.leaseToken}`,
    });
  } catch (error) {
    console.error("usage record failed", { operationId: e.operationId, error: safeErrorSummary(error) });
  }
}

/** Atomically takes the reconcile slot when the cadence has elapsed. Exactly one concurrent caller wins. */
async function claimReconcileSlot(db: Db, now: Date, everyMs: number): Promise<boolean> {
  const cutoff = new Date(now.getTime() - everyMs);
  const won = await db
    .insert(workerState)
    .values({ key: WORKER_STATE_KEY, lastReconcileAt: now })
    .onConflictDoUpdate({
      target: workerState.key,
      set: { lastReconcileAt: now, updatedAt: now },
      setWhere: sql`${workerState.lastReconcileAt} is null or ${workerState.lastReconcileAt} < ${cutoff.toISOString()}::timestamptz`,
    })
    .returning({ key: workerState.key });
  return won.length > 0;
}

export async function runWorkerTick(db: Db, opts: WorkerTickOptions = {}): Promise<WorkerTickResult> {
  const clock = opts.clock ?? Date.now;
  const startMs = clock();
  const maxRuns = clamp(opts.maxRuns, TICK_DEFAULTS.maxRuns, 1, TICK_DEFAULTS.maxRunsCap);
  const maxRuntimeMs = clamp(opts.maxRuntimeMs, TICK_DEFAULTS.maxRuntimeMs, 100, TICK_DEFAULTS.maxRuntimeCapMs);
  const deadlineAtMs = startMs + maxRuntimeMs;
  const now = opts.now ?? new Date(startMs);

  await db
    .insert(workerState)
    .values({ key: WORKER_STATE_KEY, lastTickStartedAt: new Date(startMs) })
    .onConflictDoUpdate({ target: workerState.key, set: { lastTickStartedAt: new Date(startMs), updatedAt: new Date(startMs) } });

  const runs = await processDueRuns(db, {
    ...(opts.now ? { now: opts.now } : {}),
    clock,
    batchSize: maxRuns,
    chunkSize: clamp(opts.chunkSize, TICK_DEFAULTS.chunkSize, 1, maxRuns),
    perTenantTickLimit: clamp(opts.perTenantTickLimit, TICK_DEFAULTS.perTenantTickLimit, 1, maxRuns),
    deadlineAtMs,
    workerId: opts.workerId ?? `worker-${randomUUID().slice(0, 8)}`,
    sender: opts.sender,
    leaseMs: opts.leaseMs,
    runTimeoutMs: opts.runTimeoutMs,
    sendTimeoutMs: opts.sendTimeoutMs,
    backoffBaseMs: opts.backoffBaseMs,
    onJobFinished: (e) => recordJobRuntime(db, e),
  });

  let reconciledStores: number | null = null;
  let reconcileFailed = false;
  const everyMs = Math.max(60_000, opts.reconcileEveryMs ?? TICK_DEFAULTS.reconcileEveryMs);
  if (clock() < deadlineAtMs && (await claimReconcileSlot(db, now, everyMs))) {
    try {
      reconciledStores = await reconcileStaleStores(db, {
        limit: clamp(opts.reconcileLimit, TICK_DEFAULTS.reconcileLimit, 1, 100),
        now,
        olderThan: new Date(now.getTime() - everyMs),
      });
    } catch (error) {
      reconcileFailed = true;
      console.error("stale store reconcile failed", { error: safeErrorSummary(error) });
    }
  }

  let reverifiedDomains: ReverifySummary | null = null;
  const reverifyLimit = clamp(opts.reverifyDomainsLimit, 0, 0, TICK_DEFAULTS.reverifyDomainsLimitCap);
  if (reverifyLimit > 0 && clock() < deadlineAtMs) {
    try {
      reverifiedDomains = await reverifyDueDomains(db, opts.dnsResolver, { limit: reverifyLimit, now, shouldStop: () => clock() >= deadlineAtMs });
    } catch (error) {
      console.error("domain re-verification failed", { error: safeErrorSummary(error) });
    }
  }

  let expiredOrders: ExpirySummary | null = null;
  const expireLimit = clamp(opts.expireOrdersLimit, EXPIRY_LIMITS.defaultBatch, 0, EXPIRY_LIMITS.maxBatch);
  if (expireLimit > 0 && clock() < deadlineAtMs) {
    try {
      expiredOrders = await expireUnpaidOrders(db, {
        now,
        limit: expireLimit,
        ...(opts.paymentWindowMinutes ? { defaultMinutes: opts.paymentWindowMinutes } : {}),
        shouldStop: () => clock() >= deadlineAtMs,
      });
    } catch (error) {
      console.error("unpaid order expiry failed", { error: safeErrorSummary(error) });
    }
  }

  if (clock() < deadlineAtMs) {
    try {
      await sweepStaleReservations(db, new Date(clock())); // AI calls whose server stopped before settling
    } catch (error) {
      console.error("AI reservation sweep failed", { error: safeErrorSummary(error) });
    }
  }

  let emailOutbox: DrainSummary | null = null;
  const emailLimit = clamp(opts.emailDrainLimit, 20, 0, 100);
  if (emailLimit > 0 && clock() < deadlineAtMs) {
    try {
      emailOutbox = await drainEmailOutbox(db, { limit: emailLimit, now, provider: opts.emailProvider, shouldStop: () => clock() >= deadlineAtMs });
    } catch (error) {
      console.error("email outbox drain failed", { error: safeErrorSummary(error) });
    }
  }

  let connectorImports: WorkerTickResult["connectorImports"] = null;
  const importLimit = clamp(opts.connectorImportLimit, 3, 0, 20);
  if (importLimit > 0 && clock() < deadlineAtMs) {
    try {
      connectorImports = await processWooImports(db, { limit: importLimit, deadlineAtMs, clockMs: clock, deps: opts.connectorDeps });
    } catch (error) {
      console.error("connector import step failed", { error: safeErrorSummary(error) });
    }
  }

  const endMs = clock();
  const result: WorkerTickResult = {
    startedAt: new Date(startMs).toISOString(),
    durationMs: Math.max(0, endMs - startMs),
    timeBudgetReached: endMs >= deadlineAtMs,
    runs,
    reconciledStores,
    reconcileFailed,
    reverifiedDomains,
    expiredOrders,
    emailOutbox,
    connectorImports,
  };
  await db
    .insert(workerState)
    .values({ key: WORKER_STATE_KEY, lastTickFinishedAt: new Date(endMs), lastTickSummary: result })
    .onConflictDoUpdate({
      target: workerState.key,
      set: { lastTickFinishedAt: new Date(endMs), lastTickSummary: result, updatedAt: new Date(endMs) },
    });
  return result;
}

/** Platform-level heartbeat for a "last worker activity" indicator. `null` = the worker has never run. */
export async function getLastWorkerActivity(db: Db): Promise<Date | null> {
  const [row] = await db.select({ at: workerState.lastTickFinishedAt }).from(workerState).limit(1);
  return row?.at ?? null;
}
