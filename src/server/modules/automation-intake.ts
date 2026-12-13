/**
 * Event -> automation runs. Called INSIDE the event-ingestion transaction (events.ts), so a run can
 * never exist without its event and an accepted event can never miss its runs:
 *   - atomic with the event insert (no after-commit gap where a crash would lose the enqueue);
 *   - idempotent: the same (automation, event) and the same per-cart run key can only ever produce
 *     one run (unique constraints + ON CONFLICT DO NOTHING), so a duplicate delivery adds nothing;
 *   - cheap: duplicates return before reaching here; the only reads are one indexed query for the
 *     store's active automations and (only if the event name is a stop trigger) the pending runs
 *     that declare it as a stop condition. No messaging or provider call happens at intake.
 */
import { safeErrorSummary } from "@/server/logging";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { automationRuns, automations, events, operations } from "@/server/db/schema";
import {
  computeRunKey,
  conditionsPass,
  parseDefinition,
  stopMatches,
  triggerMatches,
  type AutomationDefinition,
  type EventPayload,
} from "./automation-definition";

export const AUTOMATION_JOB_KIND = "automation.run";
/** Runs in these states have not started executing a step right now and may be cancelled safely. */
export const CANCELLABLE_RUN_STATUSES = ["queued", "paused", "needs_attention"] as const;
const MAX_STOP_SCAN = 500;
const STOP_PAGE = 100;

export interface IntakeEvent {
  tenantId: string;
  storeId: string;
  /** events.id (the row id, not the producer's event_id). */
  eventRowId: string;
  eventName: string;
  occurredAt: Date;
  payload: EventPayload;
  now: Date;
}

/** Seconds of leading delay steps are folded into the first schedule, saving one worker cycle. */
function initialCursor(def: AutomationDefinition): { stepIndex: number; delaySeconds: number } {
  let i = 0;
  let delaySeconds = 0;
  while (def.steps[i]?.type === "delay") {
    delaySeconds += (def.steps[i] as { seconds: number }).seconds;
    i++;
  }
  return { stepIndex: i, delaySeconds };
}

export async function applyAutomationsForEvent(db: Db, ev: IntakeEvent): Promise<{ created: number; cancelled: number }> {
  const cancelled = await cancelRunsStoppedBy(db, ev);
  const created = await createMatchingRuns(db, ev);
  return { created, cancelled };
}

async function createMatchingRuns(db: Db, ev: IntakeEvent): Promise<number> {
  const active = await db
    .select()
    .from(automations)
    .where(and(eq(automations.tenantId, ev.tenantId), eq(automations.storeId, ev.storeId), eq(automations.status, "active")));
  let created = 0;
  for (const a of active) {
    const parsed = parseDefinition(a.definition);
    if (!parsed.success) continue; // an invalid stored definition never runs
    const def = parsed.data;
    if (!triggerMatches(def, ev.eventName) || !conditionsPass(def, ev.payload)) continue;

    const runId = randomUUID();
    const { stepIndex, delaySeconds } = initialCursor(def);
    const dueAt = new Date(ev.now.getTime() + delaySeconds * 1000);
    const [op] = await db
      .insert(operations)
      .values({
        tenantId: ev.tenantId,
        storeId: ev.storeId,
        kind: AUTOMATION_JOB_KIND,
        status: "queued",
        idempotencyKey: `automation_run:${a.id}:${ev.eventRowId}`,
        input: { runId, automationId: a.id },
        runAfter: dueAt,
        maxAttempts: 5,
      })
      .onConflictDoNothing({ target: [operations.tenantId, operations.idempotencyKey] })
      .returning({ id: operations.id });
    if (!op) continue; // same event already produced a run for this automation

    const [run] = await db
      .insert(automationRuns)
      .values({
        id: runId,
        tenantId: ev.tenantId,
        storeId: ev.storeId,
        automationId: a.id,
        eventRowId: ev.eventRowId,
        operationId: op.id,
        runKey: computeRunKey(def, ev.payload),
        status: "queued",
        definitionVersion: a.definitionVersion,
        definitionSnapshot: def,
        stepIndex,
        nextRunAt: dueAt,
      })
      .onConflictDoNothing()
      .returning({ id: automationRuns.id });
    if (!run) {
      // e.g. a second add_to_cart for a cart that already has a recovery run: drop the orphan job.
      await db.delete(operations).where(and(eq(operations.id, op.id), eq(operations.tenantId, ev.tenantId)));
      continue;
    }
    created++;
  }
  return created;
}

/**
 * Cancels pending runs whose stop rules match this event. In-flight runs re-check before each action.
 * Bounded: the scan reads at most MAX_STOP_SCAN pending runs per event (keyset pages of STOP_PAGE).
 * Runs beyond the bound are not lost: the worker re-checks stop rules before every send.
 */
async function cancelRunsStoppedBy(db: Db, ev: IntakeEvent): Promise<number> {
  let cancelled = 0;
  let scanned = 0;
  let afterId: string | null = null;
  while (scanned < MAX_STOP_SCAN) {
    const page = await db
      .select({
        id: automationRuns.id,
        operationId: automationRuns.operationId,
        snapshot: automationRuns.definitionSnapshot,
        triggerPayload: events.payload,
        triggerOccurredAt: events.occurredAt,
      })
      .from(automationRuns)
      .innerJoin(events, eq(events.id, automationRuns.eventRowId))
      .where(
        and(
          eq(automationRuns.tenantId, ev.tenantId),
          eq(automationRuns.storeId, ev.storeId),
          inArray(automationRuns.status, [...CANCELLABLE_RUN_STATUSES]),
          sql`${automationRuns.definitionSnapshot} -> 'stop' @> jsonb_build_array(jsonb_build_object('event', ${ev.eventName}::text))`,
          afterId ? gt(automationRuns.id, afterId) : undefined,
        ),
      )
      .orderBy(asc(automationRuns.id))
      .limit(Math.min(STOP_PAGE, MAX_STOP_SCAN - scanned));
    if (page.length === 0) break;
    scanned += page.length;
    afterId = page[page.length - 1]!.id;
    for (const c of page) {
      const parsed = parseDefinition(c.snapshot);
      if (!parsed.success || ev.occurredAt < c.triggerOccurredAt) continue;
      const hit = parsed.data.stop.find((s) =>
        stopMatches(s, { name: ev.eventName, payload: ev.payload }, c.triggerPayload as EventPayload),
      );
      if (!hit) continue;
      if (await cancelRun(db, { tenantId: ev.tenantId, runId: c.id, operationId: c.operationId, reason: `stopped:${hit.event}`, now: ev.now })) {
        cancelled++;
      }
    }
    if (page.length < STOP_PAGE) break;
  }
  return cancelled;
}

/**
 * Cancels a PENDING run (guarded: a run that is executing or finished is left alone). Job and run rows
 * change in ONE transaction, so a crash between the two writes can never leave a cancelled job with a
 * run that still looks queued.
 */
export async function cancelRun(
  db: Db,
  p: { tenantId: string; runId: string; operationId: string; reason: string; now: Date },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const op = await tx
      .update(operations)
      .set({ status: "cancelled", lockedUntil: null, finishedAt: p.now, updatedAt: p.now })
      .where(
        and(
          eq(operations.id, p.operationId),
          eq(operations.tenantId, p.tenantId),
          inArray(operations.status, [...CANCELLABLE_RUN_STATUSES]),
        ),
      )
      .returning({ id: operations.id });
    if (op.length === 0) return false;
    await tx
      .update(automationRuns)
      .set({ status: "cancelled", stopReason: p.reason, waitingReason: null, nextRunAt: null, finishedAt: p.now, updatedAt: p.now })
      .where(and(eq(automationRuns.id, p.runId), eq(automationRuns.tenantId, p.tenantId)));
    return true;
  });
}

/**
 * Safe wrapper for the ingestion transaction: runs in a SAVEPOINT so a defect in automation code can
 * never reject or roll back an accepted event. On failure the event is flagged `failed` (visible in the
 * event log) and can be re-driven: applyAutomationsForEvent is idempotent.
 */
export async function applyAutomationsForEventSafely(tx: Db, ev: IntakeEvent): Promise<void> {
  try {
    await tx.transaction(async (sp) => {
      await applyAutomationsForEvent(sp as unknown as Db, ev);
    });
  } catch (error) {
    console.error("automation intake failed", { eventRowId: ev.eventRowId, error: safeErrorSummary(error) });
    await tx
      .update(events)
      .set({ processingStatus: "failed" })
      .where(and(eq(events.id, ev.eventRowId), eq(events.tenantId, ev.tenantId)));
  }
}
