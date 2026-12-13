/**
 * Automation worker. Jobs are rows in the persisted `operations` table (kind "automation.run"),
 * claimed with row locks (FOR UPDATE SKIP LOCKED) + a lease (`locked_until`), so:
 *   - two workers never execute the same job concurrently (locks) nor sequentially-by-accident
 *     (the claim re-checks status/lease under the lock);
 *   - a crashed worker's job becomes claimable again when its lease expires; attempts count every
 *     claim, so a poison job ends `failed` instead of looping forever;
 *   - a worker that lost its lease (slow call, expired) cannot finish the job: every state write is
 *     guarded by the lease token stored in `operations.progress`.
 * Cost directive: no polling loop here. `processDueRuns` is a bounded, single pass (batchSize,
 * per-tenant cap) meant to be called by a scheduler/cron; it does nothing and costs one indexed query
 * when nothing is due.
 *
 * Delivery semantics: at-least-once with idempotency keys. The cursor is checkpointed after every
 * completed action; the only duplicate window is a crash between the provider accepting a message and
 * the checkpoint commit, which providers close by deduplicating on `OutboundMessage.idempotencyKey`.
 */
import { randomUUID } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { automationRuns, automationTasks, automations, events, operations } from "@/server/db/schema";
import { currentConsent } from "./automation-consent";
import {
  normalizeContact,
  parseDefinition,
  readPath,
  stopMatchValues,
  type AutomationDefinition,
  type EventPayload,
  type Step,
} from "./automation-definition";
import { AUTOMATION_JOB_KIND } from "./automation-intake";
import { operationTransitions, assertTransition } from "./state-machines";
import { UnconfiguredMessageSender, type MessageSender } from "./message-sender";
import type { OperationStatus } from "@/server/db/schema";

export const DEFAULT_BATCH_SIZE = 20;
export const MAX_BATCH_SIZE = 100;
export const DEFAULT_PER_TENANT_LIMIT = 5;
export const DEFAULT_LEASE_MS = 5 * 60 * 1000;
export const DEFAULT_BACKOFF_BASE_MS = 30_000;
const BACKOFF_CAP_MS = 60 * 60 * 1000;

export function backoffMs(attempt: number, baseMs = DEFAULT_BACKOFF_BASE_MS): number {
  return Math.min(BACKOFF_CAP_MS, baseMs * 2 ** Math.max(0, attempt - 1));
}

export interface ProcessOptions {
  now?: Date;
  batchSize?: number;
  workerId?: string;
  sender?: MessageSender;
  /** Max jobs one tenant may take from a single batch (fairness). */
  perTenantLimit?: number;
  leaseMs?: number;
  backoffBaseMs?: number;
}

export interface ProcessSummary {
  claimed: number;
  completed: number;
  delayed: number;
  retried: number;
  failed: number;
  cancelled: number;
  needsAttention: number;
  paused: number;
  /** Lease lost / unexpected: left for lease-expiry recovery. */
  abandoned: number;
}

interface ClaimedJob {
  id: string;
  tenantId: string;
  storeId: string | null;
  runId: string | null;
  attempts: number;
  maxAttempts: number;
  token: string;
}

interface StepLogEntry {
  step: number;
  action: string;
  outcome: string;
  at: string;
  detail?: string;
}

function rowsOf<T>(res: unknown): T[] {
  return (Array.isArray(res) ? res : ((res as { rows?: T[] }).rows ?? [])) as T[];
}

const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/** Jobs whose lease expired too many times are failed (never silently retried forever). */
async function failExhaustedJobs(db: Db, now: Date, limit: number): Promise<number> {
  const stuck = await db
    .select({ id: operations.id, tenantId: operations.tenantId })
    .from(operations)
    .where(
      and(
        eq(operations.kind, AUTOMATION_JOB_KIND),
        eq(operations.status, "in_progress"),
        lt(operations.lockedUntil, now),
        sql`${operations.attempts} >= ${operations.maxAttempts}`,
      ),
    )
    .limit(limit);
  for (const s of stuck) {
    const msg = "Stopped after repeated worker failures. Review and retry.";
    const upd = await db
      .update(operations)
      .set({ status: "failed", lockedUntil: null, errorSummary: msg, finishedAt: now, updatedAt: now })
      .where(
        and(
          eq(operations.id, s.id),
          eq(operations.tenantId, s.tenantId),
          eq(operations.status, "in_progress"),
          lt(operations.lockedUntil, now),
        ),
      )
      .returning({ id: operations.id });
    if (upd.length > 0) {
      await db
        .update(automationRuns)
        .set({ status: "failed", lastError: msg, nextRunAt: null, finishedAt: now, updatedAt: now })
        .where(and(eq(automationRuns.operationId, s.id), eq(automationRuns.tenantId, s.tenantId)));
    }
  }
  return stuck.length;
}

async function claimJobs(
  db: Db,
  p: { now: Date; batchSize: number; perTenantLimit: number; leaseMs: number; workerId: string },
): Promise<ClaimedJob[]> {
  return db.transaction(async (tx) => {
    // 1. Fair candidate list: round-robin across tenants (rank within tenant, then by due time).
    const cand = rowsOf<{ id: string }>(
      await tx.execute(sql`
        SELECT c.id FROM (
          SELECT o.id, o.run_after,
                 row_number() OVER (PARTITION BY o.tenant_id ORDER BY o.run_after, o.id) AS rn
          FROM operations o
          WHERE o.kind = ${AUTOMATION_JOB_KIND}
            AND o.attempts < o.max_attempts
            AND ((o.status = 'queued' AND o.run_after <= ${ts(p.now)})
              OR (o.status = 'in_progress' AND o.locked_until < ${ts(p.now)}))
        ) c
        WHERE c.rn <= ${p.perTenantLimit}
        ORDER BY c.rn, c.run_after
        LIMIT ${p.batchSize}`),
    );
    if (cand.length === 0) return [];
    const ids = sql.join(
      cand.map((c) => sql`${c.id}::uuid`),
      sql`, `,
    );
    // 2. Lock + lease. SKIP LOCKED skips rows another worker is claiming; the eligibility predicate is
    //    re-checked under the lock, so a job another worker already claimed is not claimed twice.
    const claimed = rowsOf<{
      id: string;
      tenant_id: string;
      store_id: string | null;
      input: { runId?: string } | null;
      attempts: number;
      max_attempts: number;
      token: string;
    }>(
      await tx.execute(sql`
        UPDATE operations o
        SET status = 'in_progress',
            attempts = o.attempts + 1,
            locked_until = ${ts(new Date(p.now.getTime() + p.leaseMs))},
            started_at = coalesce(o.started_at, ${ts(p.now)}),
            progress = jsonb_build_object('workerId', ${p.workerId}::text, 'leaseToken', gen_random_uuid()::text),
            updated_at = ${ts(p.now)}
        WHERE o.id IN (
          SELECT s.id FROM operations s
          WHERE s.id IN (${ids})
            AND s.kind = ${AUTOMATION_JOB_KIND}
            AND s.attempts < s.max_attempts
            AND ((s.status = 'queued' AND s.run_after <= ${ts(p.now)})
              OR (s.status = 'in_progress' AND s.locked_until < ${ts(p.now)}))
          FOR UPDATE SKIP LOCKED)
        RETURNING o.id, o.tenant_id, o.store_id, o.input, o.attempts, o.max_attempts,
                  o.progress ->> 'leaseToken' AS token`),
    );
    const jobs = claimed.map<ClaimedJob>((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      storeId: r.store_id,
      runId: r.input?.runId ?? null,
      attempts: r.attempts,
      maxAttempts: r.max_attempts,
      token: r.token,
    }));
    for (const j of jobs) {
      await tx
        .update(automationRuns)
        .set({ status: "in_progress", updatedAt: p.now })
        .where(and(eq(automationRuns.operationId, j.id), eq(automationRuns.tenantId, j.tenantId)));
    }
    return jobs;
  });
}

type Finish =
  | { kind: "completed" }
  | { kind: "delay"; dueAt: Date }
  | { kind: "retry"; dueAt: Date; error: string }
  | { kind: "failed"; error: string }
  | { kind: "needs_attention"; error: string }
  | { kind: "cancelled"; reason: string }
  | { kind: "paused" };

const TARGET: Record<Finish["kind"], OperationStatus> = {
  completed: "completed",
  delay: "queued",
  retry: "queued",
  failed: "failed",
  needs_attention: "needs_attention",
  cancelled: "cancelled",
  paused: "paused",
};

/** Lease-guarded terminal/transition write for job + run. Returns false if the lease was lost. */
async function finish(
  db: Db,
  job: ClaimedJob,
  now: Date,
  f: Finish,
  cursor: { stepIndex: number; log: StepLogEntry[] },
): Promise<boolean> {
  const target = TARGET[f.kind];
  assertTransition(operationTransitions, "in_progress", target, "Automation run");
  const terminal = ["completed", "failed", "cancelled"].includes(target);
  const error = "error" in f ? f.error : null;
  const dueAt = "dueAt" in f ? f.dueAt : null;
  return db.transaction(async (tx) => {
    const op = await tx
      .update(operations)
      .set({
        status: target,
        lockedUntil: null,
        progress: null,
        runAfter: dueAt ?? undefined,
        attempts: f.kind === "delay" || f.kind === "completed" ? 0 : undefined,
        errorSummary: error,
        finishedAt: terminal ? now : null,
        updatedAt: now,
      })
      .where(
        and(
          eq(operations.id, job.id),
          eq(operations.tenantId, job.tenantId),
          eq(operations.status, "in_progress"),
          sql`${operations.progress} ->> 'leaseToken' = ${job.token}`,
        ),
      )
      .returning({ id: operations.id });
    if (op.length === 0) return false; // lease lost: someone else owns this job now
    await tx
      .update(automationRuns)
      .set({
        status: target,
        stepIndex: cursor.stepIndex,
        stepLog: cursor.log,
        nextRunAt: dueAt,
        stopReason: f.kind === "cancelled" ? f.reason : undefined,
        lastError: error,
        finishedAt: terminal ? now : null,
        updatedAt: now,
      })
      .where(and(eq(automationRuns.operationId, job.id), eq(automationRuns.tenantId, job.tenantId)));
    return true;
  });
}

/** Persists progress after a completed action and extends the lease. False = lease lost. */
async function checkpoint(
  db: Db,
  job: ClaimedJob,
  now: Date,
  leaseMs: number,
  cursor: { stepIndex: number; log: StepLogEntry[] },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const op = await tx
      .update(operations)
      .set({ lockedUntil: new Date(now.getTime() + leaseMs), attempts: 1, updatedAt: now })
      .where(
        and(
          eq(operations.id, job.id),
          eq(operations.tenantId, job.tenantId),
          eq(operations.status, "in_progress"),
          sql`${operations.progress} ->> 'leaseToken' = ${job.token}`,
        ),
      )
      .returning({ id: operations.id });
    if (op.length === 0) return false;
    await tx
      .update(automationRuns)
      .set({ stepIndex: cursor.stepIndex, stepLog: cursor.log, lastError: null, updatedAt: now })
      .where(and(eq(automationRuns.operationId, job.id), eq(automationRuns.tenantId, job.tenantId)));
    return true;
  });
}

async function stoppedBy(
  db: Db,
  job: ClaimedJob,
  def: AutomationDefinition,
  trigger: { payload: EventPayload; occurredAt: Date },
  storeId: string,
): Promise<string | null> {
  for (const stop of def.stop) {
    for (const m of stopMatchValues(stop, trigger.payload)) {
      const [hit] = await db
        .select({ id: events.id })
        .from(events)
        .where(
          and(
            eq(events.tenantId, job.tenantId),
            eq(events.storeId, storeId),
            eq(events.eventName, stop.event),
            sql`${events.occurredAt} >= ${trigger.occurredAt.toISOString()}::timestamptz`,
            sql`${events.payload} -> 'subject' ->> ${m.field} = ${m.value}`,
          ),
        )
        .limit(1);
      if (hit) return `stopped:${stop.event}`;
    }
  }
  return null;
}

type ActionResult =
  | { ok: true; entry: Omit<StepLogEntry, "step" | "at"> }
  | { ok: false; finish: Finish; entry: Omit<StepLogEntry, "step" | "at"> };

async function runAction(
  db: Db,
  job: ClaimedJob,
  step: Extract<Step, { type: "action" }>,
  stepIndex: number,
  ctx: { storeId: string; runId: string; payload: EventPayload; sender: MessageSender; now: Date; attempt: number; backoffBaseMs: number },
): Promise<ActionResult> {
  if (step.action === "record_task") {
    await db
      .insert(automationTasks)
      .values({ tenantId: job.tenantId, storeId: ctx.storeId, runId: ctx.runId, stepIndex, title: step.title })
      .onConflictDoNothing();
    return { ok: true, entry: { action: "record_task", outcome: "task_recorded" } };
  }

  const contact = normalizeContact(step.channel, readPath(ctx.payload, step.contactPath));
  if (!contact) {
    return {
      ok: false,
      finish: { kind: "cancelled", reason: "skipped_no_contact" },
      entry: { action: "send_message", outcome: "skipped_no_contact", detail: "No valid contact on the event." },
    };
  }
  const consent = await currentConsent(db, {
    tenantId: job.tenantId,
    storeId: ctx.storeId,
    contact,
    channel: step.channel,
    purpose: step.purpose,
  });
  if (consent !== "granted") {
    return {
      ok: false,
      finish: { kind: "cancelled", reason: "skipped_no_consent" },
      entry: { action: "send_message", outcome: "skipped_no_consent", detail: consent === "revoked" ? "Consent revoked." : "No consent on record." },
    };
  }

  let result: Awaited<ReturnType<MessageSender["send"]>>;
  try {
    result = await ctx.sender.send({
      tenantId: job.tenantId,
      storeId: ctx.storeId,
      channel: step.channel,
      to: contact,
      template: step.template,
      purpose: step.purpose,
      idempotencyKey: `${ctx.runId}:${stepIndex}`,
    });
  } catch {
    result = { ok: false, kind: "retryable", error: "The messaging provider could not be reached." };
  }
  if (result.ok) {
    return { ok: true, entry: { action: "send_message", outcome: "sent", detail: result.providerMessageId } };
  }
  const entry = { action: "send_message", outcome: `send_${result.kind}`, detail: result.error };
  if (result.kind === "not_configured") return { ok: false, finish: { kind: "needs_attention", error: result.error }, entry };
  if (result.kind === "permanent") return { ok: false, finish: { kind: "failed", error: result.error }, entry };
  if (ctx.attempt >= job.maxAttempts) {
    return { ok: false, finish: { kind: "failed", error: `${result.error} (gave up after ${ctx.attempt} attempts)` }, entry };
  }
  return {
    ok: false,
    finish: { kind: "retry", dueAt: new Date(ctx.now.getTime() + backoffMs(ctx.attempt, ctx.backoffBaseMs)), error: result.error },
    entry,
  };
}

async function executeJob(db: Db, job: ClaimedJob, o: Required<Omit<ProcessOptions, "workerId" | "now">> & { now: Date }): Promise<Finish["kind"] | "abandoned"> {
  const now = o.now;
  const [run] = job.runId
    ? await db
        .select()
        .from(automationRuns)
        .where(
          and(eq(automationRuns.id, job.runId), eq(automationRuns.tenantId, job.tenantId), eq(automationRuns.operationId, job.id)),
        )
        .limit(1)
    : [];
  const log = ((run?.stepLog as StepLogEntry[] | undefined) ?? []).slice();
  const fin = async (f: Finish, stepIndex: number) =>
    (await finish(db, job, now, f, { stepIndex, log })) ? f.kind : "abandoned";

  if (!run) {
    // No run owns this job (should be impossible): fail it visibly instead of dropping it.
    const ok = await finish(db, job, now, { kind: "failed", error: "Run record is missing." }, { stepIndex: 0, log });
    return ok ? "failed" : "abandoned";
  }
  const parsed = parseDefinition(run.definitionSnapshot);
  const [automation] = await db
    .select({ status: automations.status })
    .from(automations)
    .where(and(eq(automations.id, run.automationId), eq(automations.tenantId, job.tenantId)))
    .limit(1);
  const [trigger] = await db
    .select({ payload: events.payload, occurredAt: events.occurredAt })
    .from(events)
    .where(and(eq(events.id, run.eventRowId), eq(events.tenantId, job.tenantId)))
    .limit(1);
  if (!parsed.success || !trigger) {
    return fin({ kind: "failed", error: "The run's definition or trigger event is unavailable." }, run.stepIndex);
  }
  if (!automation) return fin({ kind: "cancelled", reason: "automation_deleted" }, run.stepIndex);
  if (automation.status !== "active") return fin({ kind: "paused" }, run.stepIndex);

  const def = parsed.data;
  const payload = trigger.payload as EventPayload;
  let stepIndex = run.stepIndex;
  let attempt = job.attempts;

  for (;;) {
    const step = def.steps[stepIndex];
    if (!step) return fin({ kind: "completed" }, stepIndex);
    if (step.type === "delay") {
      log.push({ step: stepIndex, action: "delay", outcome: "scheduled", at: now.toISOString(), detail: `${step.seconds}s` });
      return fin({ kind: "delay", dueAt: new Date(now.getTime() + step.seconds * 1000) }, stepIndex + 1);
    }
    // Stop rules are re-checked immediately before every action.
    const stop = await stoppedBy(db, job, def, { payload, occurredAt: trigger.occurredAt }, run.storeId);
    if (stop) {
      log.push({ step: stepIndex, action: step.action, outcome: "stopped", at: now.toISOString(), detail: stop });
      return fin({ kind: "cancelled", reason: stop }, stepIndex);
    }
    if (step.type === "action" && step.action === "send_message") {
      // A merchant may pause or delete the automation while earlier steps ran: re-check right before sending.
      const [still] = await db
        .select({ status: automations.status })
        .from(automations)
        .where(and(eq(automations.id, run.automationId), eq(automations.tenantId, job.tenantId)))
        .limit(1);
      if (!still) return fin({ kind: "cancelled", reason: "automation_deleted" }, stepIndex);
      if (still.status !== "active") return fin({ kind: "paused" }, stepIndex);
    }
    const r = await runAction(db, job, step, stepIndex, {
      storeId: run.storeId,
      runId: run.id,
      payload,
      sender: o.sender,
      now,
      attempt,
      backoffBaseMs: o.backoffBaseMs,
    });
    log.push({ step: stepIndex, at: now.toISOString(), ...r.entry });
    if (!r.ok) return fin(r.finish, stepIndex);
    stepIndex++;
    attempt = 1;
    if (stepIndex < def.steps.length && !(await checkpoint(db, job, now, o.leaseMs, { stepIndex, log }))) return "abandoned";
  }
}

export async function processDueRuns(db: Db, opts: ProcessOptions = {}): Promise<ProcessSummary> {
  const now = opts.now ?? new Date();
  const batchSize = Math.min(Math.max(Math.trunc(Number.isFinite(opts.batchSize) ? (opts.batchSize as number) : DEFAULT_BATCH_SIZE), 1), MAX_BATCH_SIZE);
  const perTenantLimit = Math.max(Math.trunc(opts.perTenantLimit ?? DEFAULT_PER_TENANT_LIMIT), 1);
  const leaseMs = opts.leaseMs ?? DEFAULT_LEASE_MS;
  const summary: ProcessSummary = {
    claimed: 0, completed: 0, delayed: 0, retried: 0, failed: 0, cancelled: 0, needsAttention: 0, paused: 0, abandoned: 0,
  };

  summary.failed += await failExhaustedJobs(db, now, batchSize);
  const jobs = await claimJobs(db, {
    now,
    batchSize,
    perTenantLimit,
    leaseMs,
    workerId: opts.workerId ?? `worker-${randomUUID().slice(0, 8)}`,
  });
  summary.claimed = jobs.length;
  const resolved = {
    sender: opts.sender ?? new UnconfiguredMessageSender(),
    perTenantLimit,
    batchSize,
    leaseMs,
    backoffBaseMs: opts.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS,
    now,
  };
  for (const job of jobs) {
    let outcome: Finish["kind"] | "abandoned";
    try {
      outcome = await executeJob(db, job, resolved);
    } catch (error) {
      // Unexpected defect: log a safe message and leave the job to lease-expiry recovery.
      console.error("automation job crashed", { jobId: job.id, error: error instanceof Error ? error.message : "unknown" });
      outcome = "abandoned";
    }
    switch (outcome) {
      case "completed": summary.completed++; break;
      case "delay": summary.delayed++; break;
      case "retry": summary.retried++; break;
      case "failed": summary.failed++; break;
      case "cancelled": summary.cancelled++; break;
      case "needs_attention": summary.needsAttention++; break;
      case "paused": summary.paused++; break;
      default: summary.abandoned++;
    }
  }
  return summary;
}

