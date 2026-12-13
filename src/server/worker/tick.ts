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
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { workerState } from "@/server/db/schema";
import { processDueRuns, type JobFinishedEvent, type ProcessSummary } from "@/server/modules/automation-engine";
import type { MessageSender } from "@/server/modules/message-sender";
import { dayPeriod, reconcileStaleStores, recordUsage } from "@/server/modules/usage";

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
    console.error("usage record failed", { operationId: e.operationId, error: error instanceof Error ? error.message : "unknown" });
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
      console.error("stale store reconcile failed", { error: error instanceof Error ? error.message : "unknown" });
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
