/** Tenant-scoped, authorised service functions for automations and their runs. */
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { automationRuns, automations, events, operations, type Automation } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { cancelRun, CANCELLABLE_RUN_STATUSES } from "./automation-intake";
import { parseDefinition, type AutomationDefinition } from "./automation-definition";
import { DomainError } from "./errors";
import { getStore } from "./stores";
import { stores } from "@/server/db/schema";
import { canTransition } from "./state-machines";
import { visibleText, zodFieldErrors } from "./validation";

type AutomationStatus = Automation["status"];
export const automationTransitions: Record<AutomationStatus, readonly AutomationStatus[]> = {
  draft: ["active"],
  active: ["paused"],
  paused: ["active", "draft"],
};

/** Upper bound of automations per store (draft, active and paused all count). */
export const MAX_AUTOMATIONS_PER_STORE = 50;

const nameSchema = visibleText(2, 80, "Name must be at least 2 characters.");

function parseOrThrow(definition: unknown): AutomationDefinition {
  const parsed = parseDefinition(definition);
  if (!parsed.success) {
    throw new DomainError("validation", "The automation definition is not valid.", zodFieldErrors(parsed.error));
  }
  return parsed.data;
}

async function loadAutomation(db: Db, ctx: TenantContext, id: string): Promise<Automation> {
  const [row] = await db
    .select()
    .from(automations)
    .where(and(eq(automations.id, id), eq(automations.tenantId, ctx.tenantId)))
    .limit(1);
  if (!row) throw new DomainError("not_found", "Automation not found.");
  return row;
}

const uuidSchema = z.uuid();
const checkId = (id: string, what: string) => {
  if (!uuidSchema.safeParse(id).success) throw new DomainError("not_found", `${what} not found.`);
};

export async function createAutomation(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  input: { name: string; definition: unknown },
): Promise<Automation> {
  authorize(ctx, "automation.manage");
  await getStore(db, ctx, storeId);
  const name = nameSchema.safeParse(input.name);
  if (!name.success) throw new DomainError("validation", "Please correct the highlighted fields.", { name: name.error.issues[0]!.message });
  const def = parseOrThrow(input.definition);
  return db.transaction(async (tx) => {
    // Lock the store row so two concurrent creates cannot both slip under the cap.
    await tx.select({ id: stores.id }).from(stores).where(and(eq(stores.id, storeId), eq(stores.tenantId, ctx.tenantId))).for("update");
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(automations)
      .where(and(eq(automations.tenantId, ctx.tenantId), eq(automations.storeId, storeId)));
    if (Number(n) >= MAX_AUTOMATIONS_PER_STORE) {
      throw new DomainError("conflict", `A store can have at most ${MAX_AUTOMATIONS_PER_STORE} automations. Delete or reuse one first.`);
    }
    const [row] = await tx
      .insert(automations)
      .values({ tenantId: ctx.tenantId, storeId, name: name.data, status: "draft", definition: def, createdByUserId: ctx.userId })
      .returning();
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId, storeId, actorType: "user", actorId: ctx.userId,
      action: "automation.created", targetType: "automation", targetId: row!.id, summary: { triggers: def.trigger.events },
    });
    return row!;
  });
}

export async function updateAutomation(
  db: Db,
  ctx: TenantContext,
  automationId: string,
  input: { name?: string; definition?: unknown },
): Promise<Automation> {
  authorize(ctx, "automation.manage");
  checkId(automationId, "Automation");
  const existing = await loadAutomation(db, ctx, automationId);
  const patch: Partial<Pick<Automation, "name" | "definition" | "definitionVersion">> = {};
  if (input.name !== undefined) {
    const name = nameSchema.safeParse(input.name);
    if (!name.success) throw new DomainError("validation", "Please correct the highlighted fields.", { name: name.error.issues[0]!.message });
    patch.name = name.data;
  }
  if (input.definition !== undefined) {
    patch.definition = parseOrThrow(input.definition);
    patch.definitionVersion = existing.definitionVersion + 1;
  }
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(automations)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(automations.id, automationId), eq(automations.tenantId, ctx.tenantId)))
      .returning();
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId, storeId: existing.storeId, actorType: "user", actorId: ctx.userId,
      action: "automation.updated", targetType: "automation", targetId: automationId,
      summary: { definitionChanged: input.definition !== undefined, version: row!.definitionVersion },
    });
    return row!;
  });
}

/** Activate / pause. Pausing parks queued runs; re-activating releases them. Nothing sends while paused. */
export async function setAutomationStatus(
  db: Db,
  ctx: TenantContext,
  automationId: string,
  status: AutomationStatus,
): Promise<Automation> {
  authorize(ctx, "automation.manage");
  checkId(automationId, "Automation");
  const existing = await loadAutomation(db, ctx, automationId);
  if (!canTransition(automationTransitions, existing.status, status)) {
    throw new DomainError("invalid_transition", `An automation cannot move from "${existing.status}" to "${status}".`);
  }
  if (status === "active") parseOrThrow(existing.definition);
  const now = new Date();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(automations)
      .set({ status, updatedAt: now })
      .where(and(eq(automations.id, automationId), eq(automations.tenantId, ctx.tenantId)))
      .returning();
    const runRows = await tx
      .select({ id: automationRuns.id, operationId: automationRuns.operationId })
      .from(automationRuns)
      .where(
        and(
          eq(automationRuns.tenantId, ctx.tenantId),
          eq(automationRuns.automationId, automationId),
          eq(automationRuns.status, status === "active" ? "paused" : "queued"),
        ),
      );
    if (runRows.length > 0 && (status === "active" || status === "paused" || status === "draft")) {
      const next = status === "active" ? "queued" : "paused";
      const from = status === "active" ? "paused" : "queued";
      const opIds = runRows.map((r) => r.operationId);
      await tx
        .update(operations)
        .set({ status: next, updatedAt: now })
        .where(and(inArray(operations.id, opIds), eq(operations.tenantId, ctx.tenantId), eq(operations.status, from)));
      await tx
        .update(automationRuns)
        .set({ status: next, updatedAt: now })
        .where(and(inArray(automationRuns.id, runRows.map((r) => r.id)), eq(automationRuns.tenantId, ctx.tenantId), eq(automationRuns.status, from)));
    }
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId, storeId: existing.storeId, actorType: "user", actorId: ctx.userId,
      action: `automation.${status === "active" ? "activated" : status === "paused" ? "paused" : "reset_to_draft"}`,
      targetType: "automation", targetId: automationId, summary: { from: existing.status, to: status },
    });
    return row!;
  });
}

export async function listAutomations(db: Db, ctx: TenantContext, storeId: string): Promise<Automation[]> {
  authorize(ctx, "automation.read");
  await getStore(db, ctx, storeId);
  return db
    .select()
    .from(automations)
    .where(and(eq(automations.tenantId, ctx.tenantId), eq(automations.storeId, storeId)))
    .orderBy(asc(automations.createdAt));
}

export async function getAutomation(db: Db, ctx: TenantContext, automationId: string): Promise<Automation> {
  authorize(ctx, "automation.read");
  checkId(automationId, "Automation");
  return loadAutomation(db, ctx, automationId);
}

export interface RunView {
  id: string;
  automationId: string;
  automationName: string;
  eventName: string;
  status: (typeof automationRuns.$inferSelect)["status"];
  stepIndex: number;
  totalSteps: number;
  nextRunAt: Date | null;
  stopReason: string | null;
  /** Persisted reason a queued run is parked (e.g. "quiet_hours"); null otherwise. */
  waitingReason: string | null;
  lastError: string | null;
  stepLog: unknown;
  createdAt: Date;
  finishedAt: Date | null;
}

/** Runs for a store, newest first. States are the persisted truth; nothing is inferred as success. */
export async function listRuns(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  opts: { automationId?: string; limit?: number } = {},
): Promise<RunView[]> {
  authorize(ctx, "automation.read");
  await getStore(db, ctx, storeId);
  const rows = await db
    .select({
      id: automationRuns.id,
      automationId: automationRuns.automationId,
      automationName: automations.name,
      eventName: events.eventName,
      status: automationRuns.status,
      stepIndex: automationRuns.stepIndex,
      snapshot: automationRuns.definitionSnapshot,
      nextRunAt: automationRuns.nextRunAt,
      stopReason: automationRuns.stopReason,
      waitingReason: automationRuns.waitingReason,
      lastError: automationRuns.lastError,
      stepLog: automationRuns.stepLog,
      createdAt: automationRuns.createdAt,
      finishedAt: automationRuns.finishedAt,
    })
    .from(automationRuns)
    .innerJoin(automations, and(eq(automations.id, automationRuns.automationId), eq(automations.tenantId, automationRuns.tenantId)))
    .innerJoin(events, and(eq(events.id, automationRuns.eventRowId), eq(events.tenantId, automationRuns.tenantId)))
    .where(
      and(
        eq(automationRuns.tenantId, ctx.tenantId),
        eq(automationRuns.storeId, storeId),
        opts.automationId ? eq(automationRuns.automationId, opts.automationId) : undefined,
      ),
    )
    .orderBy(desc(automationRuns.createdAt), desc(automationRuns.id))
    .limit(Math.min(Math.max(opts.limit ?? 50, 1), 200));
  return rows.map(({ snapshot, ...r }) => ({
    ...r,
    totalSteps: ((snapshot as { steps?: unknown[] }).steps ?? []).length,
  }));
}

/** Cancels a pending run (queued / paused / needs attention). Running or finished runs are refused. */
export async function cancelAutomationRun(db: Db, ctx: TenantContext, runId: string): Promise<void> {
  authorize(ctx, "automation.manage");
  checkId(runId, "Run");
  const [run] = await db
    .select({ id: automationRuns.id, operationId: automationRuns.operationId, storeId: automationRuns.storeId, status: automationRuns.status })
    .from(automationRuns)
    .where(and(eq(automationRuns.id, runId), eq(automationRuns.tenantId, ctx.tenantId)))
    .limit(1);
  if (!run) throw new DomainError("not_found", "Run not found.");
  if (!(CANCELLABLE_RUN_STATUSES as readonly string[]).includes(run.status)) {
    throw new DomainError("invalid_transition", `A run that is "${run.status}" cannot be cancelled.`);
  }
  const ok = await cancelRun(db, {
    tenantId: ctx.tenantId, runId, operationId: run.operationId, reason: "cancelled_by_user", now: new Date(),
  });
  if (!ok) throw new DomainError("conflict", "The run changed state; refresh and try again.");
  await recordAudit(db, {
    tenantId: ctx.tenantId, storeId: run.storeId, actorType: "user", actorId: ctx.userId,
    action: "automation.run_cancelled", targetType: "automation_run", targetId: runId,
  });
}

/**
 * Re-queues a run that ended "needs attention" (for example no messaging provider was configured
 * at the time). The engine re-checks consent, stop rules and the automation status before it sends.
 */
export async function retryAutomationRun(db: Db, ctx: TenantContext, runId: string): Promise<void> {
  authorize(ctx, "automation.manage");
  checkId(runId, "Run");
  const now = new Date();
  await db.transaction(async (tx) => {
    const [run] = await tx
      .select({ id: automationRuns.id, operationId: automationRuns.operationId, storeId: automationRuns.storeId, status: automationRuns.status })
      .from(automationRuns)
      .where(and(eq(automationRuns.id, runId), eq(automationRuns.tenantId, ctx.tenantId)))
      .for("update")
      .limit(1);
    if (!run) throw new DomainError("not_found", "Run not found.");
    if (run.status !== "needs_attention") {
      throw new DomainError("invalid_transition", `Only a run that needs attention can be retried (this one is "${run.status}").`);
    }
    const op = await tx
      .update(operations)
      .set({ status: "queued", runAfter: now, lockedUntil: null, attempts: 0, errorSummary: null, finishedAt: null, updatedAt: now })
      .where(and(eq(operations.id, run.operationId), eq(operations.tenantId, ctx.tenantId), eq(operations.status, "needs_attention")))
      .returning({ id: operations.id });
    if (op.length === 0) throw new DomainError("conflict", "The run changed state; refresh and try again.");
    await tx.update(automationRuns).set({ status: "queued", updatedAt: now }).where(eq(automationRuns.id, run.id));
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId, storeId: run.storeId, actorType: "user", actorId: ctx.userId,
      action: "automation.run_retried", targetType: "automation_run", targetId: runId,
    });
  });
}
