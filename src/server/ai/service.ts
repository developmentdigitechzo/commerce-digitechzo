import { and, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { aiTenantLimits, aiUsage } from "@/server/db/schema";
import { recordAudit } from "@/server/modules/audit";
import { DomainError } from "@/server/modules/errors";
import { getStore } from "@/server/modules/stores";
import { zodFieldErrors } from "@/server/modules/validation";
import { newTraceId } from "@/server/security/crypto";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { costMicros, findPricing, type PriceRow } from "./pricing";
import { redact } from "./redact";
import { CircuitBreaker, selectCandidates, type Candidate, type RoutingConfig } from "./router";
import {
  ProviderError,
  TASK_TYPES,
  type AiResponse,
  type AiTaskRequest,
  type ProviderAdapter,
  type ProviderResult,
} from "./types";

const MAX_TOTAL_CHARS = 100_000;
const DEFAULT_MAX_OUTPUT = 1024;
const HARD_MAX_OUTPUT = 8192;

const requestSchema = z.object({
  requestId: z.string().min(1).max(128).regex(/^[A-Za-z0-9._:-]+$/, "Use letters, numbers and . _ : - only."),
  featureKey: z.string().min(1).max(64).regex(/^[a-z0-9_.-]+$/),
  taskType: z.enum(TASK_TYPES),
  messages: z
    .array(z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string().min(1) }))
    .min(1)
    .max(50),
  storeId: z.string().nullish(),
  maxOutputTokens: z.number().int().min(1).max(HARD_MAX_OUTPUT).optional(),
  qualityTier: z.enum(["economy", "standard", "premium"]).optional(),
  dataSensitivity: z.enum(["public", "internal", "customer_data"]).optional(),
  requiredCapabilities: z.array(z.enum(["text", "structured_output", "image_input", "tool_use"])).max(4).optional(),
  maxCostMicros: z.number().int().min(0).optional(),
});

export interface AiServiceOptions {
  providers: ProviderAdapter[];
  routing: RoutingConfig;
  breaker?: CircuitBreaker;
  /** Per-attempt timeout. */
  timeoutMs?: number;
  /** Retries on the SAME provider for retryable errors (backoff + jitter). */
  maxRetries?: number;
  /** Concurrent in-flight requests allowed per tenant. */
  tenantConcurrency?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export function monthWindow(now: Date): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}

/**
 * The shared AI layer. Features call `invoke`; nothing outside this folder talks to a provider.
 * Every call is tenant-attributed, idempotent, capped and written to the usage ledger.
 */
export class AiService {
  readonly breaker: CircuitBreaker;
  private readonly providers: Map<string, ProviderAdapter>;
  private readonly inflight = new Map<string, number>();
  private readonly o: Required<Pick<AiServiceOptions, "timeoutMs" | "maxRetries" | "tenantConcurrency">> &
    Pick<AiServiceOptions, "routing" | "sleep" | "now">;

  constructor(
    private readonly db: Db,
    opts: AiServiceOptions,
  ) {
    this.providers = new Map(opts.providers.map((p) => [p.id, p]));
    this.breaker = opts.breaker ?? new CircuitBreaker();
    this.o = {
      routing: opts.routing,
      timeoutMs: opts.timeoutMs ?? 30_000,
      maxRetries: opts.maxRetries ?? 2,
      tenantConcurrency: opts.tenantConcurrency ?? 4,
      sleep: opts.sleep,
      now: opts.now,
    };
  }

  private now() {
    return this.o.now?.() ?? new Date();
  }

  async invoke(ctx: TenantContext, input: AiTaskRequest): Promise<AiResponse> {
    authorize(ctx, "ai.use");
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) {
      throw new DomainError("validation", "The AI request is invalid.", zodFieldErrors(parsed.error));
    }
    const req = parsed.data as AiTaskRequest;
    const totalChars = req.messages.reduce((n, m) => n + m.content.length, 0);
    if (totalChars > MAX_TOTAL_CHARS) {
      throw new DomainError("validation", `The AI request is too large (max ${MAX_TOTAL_CHARS} characters).`);
    }
    if (req.storeId) await getStore(this.db, ctx, req.storeId); // tenant-scoped; foreign store -> not_found

    const traceId = newTraceId();
    const messages = req.messages.map((m) => ({ ...m, content: redact(m.content).text }));
    const inputEstimate = Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4);
    const maxOut = req.maxOutputTokens ?? DEFAULT_MAX_OUTPUT;
    const now = this.now();

    // Per-tenant concurrency ceiling (runaway-loop / cost protection).
    const active = this.inflight.get(ctx.tenantId) ?? 0;
    if (active >= this.o.tenantConcurrency) {
      throw new DomainError("rate_limited", "Too many AI requests are running at once. Try again shortly.");
    }

    const candidates = selectCandidates(
      req,
      this.providers,
      this.o.routing,
      (id) => this.breaker.isAvailable(id, now.getTime()),
      inputEstimate,
    );

    const admitted = await this.admit(ctx, req, traceId, inputEstimate + maxOut, candidates.length > 0, now);
    this.inflight.set(ctx.tenantId, active + 1);
    try {
      return await this.run(ctx, req, messages, candidates, admitted.rowId, traceId, inputEstimate, maxOut);
    } finally {
      const cur = this.inflight.get(ctx.tenantId) ?? 1;
      if (cur <= 1) this.inflight.delete(ctx.tenantId);
      else this.inflight.set(ctx.tenantId, cur - 1);
    }
  }

  /**
   * Atomically: lock the tenant's limit row, reject replays, enforce the monthly cap, and
   * reserve units. Serialised per tenant so concurrent requests cannot jointly exceed the cap.
   */
  private async admit(
    ctx: TenantContext,
    req: AiTaskRequest,
    traceId: string,
    reserve: number,
    hasCandidates: boolean,
    now: Date,
  ): Promise<{ rowId: string }> {
    type Outcome = { rowId: string } | { error: DomainError };
    const outcome = await this.db.transaction(async (tx): Promise<Outcome> => {
      await tx.insert(aiTenantLimits).values({ tenantId: ctx.tenantId }).onConflictDoNothing();
      const [limits] = await tx
        .select()
        .from(aiTenantLimits)
        .where(eq(aiTenantLimits.tenantId, ctx.tenantId))
        .for("update");

      const [existing] = await tx
        .select({ id: aiUsage.id, status: aiUsage.status })
        .from(aiUsage)
        .where(and(eq(aiUsage.tenantId, ctx.tenantId), eq(aiUsage.requestId, req.requestId)))
        .limit(1);
      if (existing) {
        return {
          error: new DomainError(
            "conflict",
            `This request id was already used (status: ${existing.status}). Nothing was charged again.`,
          ),
        };
      }

      const base = {
        tenantId: ctx.tenantId,
        storeId: req.storeId ?? null,
        userId: ctx.userId,
        requestId: req.requestId,
        featureKey: req.featureKey,
        taskType: req.taskType,
        traceId,
        requestedAt: now,
      };
      const reject = async (errorCategory: string, error: DomainError): Promise<Outcome> => {
        await tx.insert(aiUsage).values({ ...base, status: "rejected", errorCategory, completedAt: now });
        return { error };
      };

      if (!hasCandidates) {
        return reject(
          "no_eligible_provider",
          new DomainError("unavailable", "No AI provider is currently available for this request. Your work is not lost; try again later."),
        );
      }

      const cap = limits?.monthlyUnitCap ?? null;
      if (cap !== null && limits?.overagePolicy !== "allow") {
        const { start, end } = monthWindow(now);
        const [row] = await tx
          .select({
            used: sql<number>`coalesce(sum(case when ${aiUsage.status} = 'succeeded' then ${aiUsage.inputUnits} + ${aiUsage.outputUnits} when ${aiUsage.status} = 'reserved' then ${aiUsage.reservedUnits} else 0 end), 0)::float8`,
          })
          .from(aiUsage)
          .where(and(eq(aiUsage.tenantId, ctx.tenantId), gte(aiUsage.requestedAt, start), lt(aiUsage.requestedAt, end)));
        if ((row?.used ?? 0) + reserve > cap) {
          return reject(
            "cap_reached",
            new DomainError(
              "limit_reached",
              "Your monthly AI usage limit has been reached. Nothing was sent to the AI provider and nothing was charged. Ask a workspace owner to review the limit.",
            ),
          );
        }
      }

      const [inserted] = await tx
        .insert(aiUsage)
        .values({ ...base, status: "reserved", reservedUnits: reserve })
        .returning({ id: aiUsage.id });
      return { rowId: inserted!.id };
    });
    if ("error" in outcome) throw outcome.error;
    return outcome;
  }

  private async run(
    ctx: TenantContext,
    req: AiTaskRequest,
    messages: AiTaskRequest["messages"],
    candidates: Candidate[],
    rowId: string,
    traceId: string,
    inputEstimate: number,
    maxOut: number,
  ): Promise<AiResponse> {
    const first = candidates[0]!;
    let attempts = 0;
    let lastError: ProviderError | null = null;
    let ceilingSkips = 0;

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i]!;
      const price = await findPricing(this.db, cand.provider.id, cand.model, this.now());

      // Hard per-request cost ceiling: unknown price cannot prove the ceiling, so skip.
      if (req.maxCostMicros !== undefined) {
        const worst = price ? costMicros(price, inputEstimate, maxOut) : Infinity;
        if (worst > req.maxCostMicros) {
          ceilingSkips++;
          continue;
        }
      }

      for (let retry = 0; retry <= this.o.maxRetries; retry++) {
        attempts++;
        try {
          const result = await this.callProvider(cand, messages, maxOut);
          this.breaker.recordSuccess(cand.provider.id);
          return await this.finish(rowId, req, traceId, cand, first, price, result, attempts);
        } catch (e) {
          const err = e instanceof ProviderError ? e : new ProviderError("transient", "Unexpected provider failure.");
          lastError = err;
          this.breaker.recordFailure(cand.provider.id, this.now().getTime());
          if (!err.retryable) break; // permanent / policy / malformed: neither retry nor fall back
          if (retry < this.o.maxRetries) {
            await this.backoff(retry);
            continue;
          }
        }
      }
      // Fallback only after a retryable failure exhausted its retries.
      if (lastError && !lastError.retryable) break;
    }

    const category = lastError?.category ?? (ceilingSkips > 0 ? "cost_ceiling" : "no_eligible_provider");
    await this.db
      .update(aiUsage)
      .set({
        status: lastError?.category === "timeout" ? "timed_out" : lastError ? "failed" : "rejected",
        errorCategory: category,
        reservedUnits: 0,
        attempts,
        provider: first.provider.id,
        model: first.model,
        completedAt: this.now(),
      })
      .where(and(eq(aiUsage.id, rowId), eq(aiUsage.tenantId, ctx.tenantId)));
    throw new DomainError(
      lastError ? "unavailable" : "limit_reached",
      lastError
        ? "The AI provider could not complete this request. Nothing was changed and no usage was charged. You can retry."
        : "No provider fits this request's cost ceiling.",
    );
  }

  private async finish(
    rowId: string,
    req: AiTaskRequest,
    traceId: string,
    used: Candidate,
    first: Candidate,
    price: PriceRow | null,
    result: ProviderResult,
    attempts: number,
  ): Promise<AiResponse> {
    const fallbackUsed = used.provider.id !== first.provider.id;
    const cost = price ? costMicros(price, result.inputUnits, result.outputUnits) : null;
    // Persist BEFORE reporting success: an unrecorded success would be unmetered spend.
    await this.db
      .update(aiUsage)
      .set({
        status: "succeeded",
        provider: used.provider.id,
        model: used.model,
        inputUnits: result.inputUnits,
        outputUnits: result.outputUnits,
        reservedUnits: 0,
        costEstimateMicros: cost,
        currency: price?.currency ?? null,
        pricingId: price?.id ?? null,
        fallbackFrom: fallbackUsed ? first.provider.id : null,
        fallbackTo: fallbackUsed ? used.provider.id : null,
        attempts,
        completedAt: this.now(),
        metadata: { pricing: price ? "configured" : "unavailable" },
      })
      .where(eq(aiUsage.id, rowId));
    return {
      requestId: req.requestId,
      traceId,
      provider: used.provider.id,
      model: used.model,
      text: result.text,
      inputUnits: result.inputUnits,
      outputUnits: result.outputUnits,
      costEstimateMicros: cost,
      currency: price?.currency ?? null,
      costBasis: "estimated",
      fallbackUsed,
    };
  }

  private async callProvider(cand: Candidate, messages: AiTaskRequest["messages"], maxOut: number): Promise<ProviderResult> {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), this.o.timeoutMs);
    try {
      const result = await Promise.race([
        cand.provider.complete({ model: cand.model, messages, maxOutputTokens: maxOut, signal: ac.signal }),
        new Promise<never>((_, reject) => {
          ac.signal.addEventListener("abort", () => reject(new ProviderError("timeout", "Provider timed out.")));
        }),
      ]);
      const ok =
        typeof result?.text === "string" &&
        result.text.length > 0 &&
        Number.isInteger(result.inputUnits) &&
        Number.isInteger(result.outputUnits) &&
        result.inputUnits >= 0 &&
        result.outputUnits >= 0;
      if (!ok) throw new ProviderError("malformed", "Provider returned an invalid response.");
      return result;
    } finally {
      clearTimeout(timer);
    }
  }

  private backoff(retry: number): Promise<void> {
    const ms = Math.min(5000, 200 * 2 ** retry) * (0.5 + Math.random() / 2); // exponential + jitter
    return this.o.sleep ? this.o.sleep(ms) : new Promise((r) => setTimeout(r, ms));
  }
}

/* ----------------------------------------------------------------- usage views */

export interface UsageSummary {
  period: { start: Date; end: Date };
  totalUnits: number;
  requests: { succeeded: number; failed: number; rejected: number; inFlight: number };
  /** Estimated vs reconciled spend are kept apart: estimates are never presented as exact charges. */
  costEstimateMicros: number;
  costReconciledMicros: number;
  pendingReconciliationCount: number;
  byFeature: { featureKey: string; units: number; requests: number }[];
  byModel: { provider: string; model: string; units: number; requests: number }[];
  cap: { monthlyUnitCap: number | null; overagePolicy: string; alertThresholdPct: number; usedPct: number | null; thresholdReached: boolean };
}

/** Tenant-scoped usage for the merchant AI Usage area. Never returns prompts or outputs. */
export async function getUsageSummary(db: Db, ctx: TenantContext, now = new Date()): Promise<UsageSummary> {
  authorize(ctx, "ai.read");
  const period = monthWindow(now);
  const inPeriod = and(eq(aiUsage.tenantId, ctx.tenantId), gte(aiUsage.requestedAt, period.start), lt(aiUsage.requestedAt, period.end));
  const units = sql<number>`coalesce(sum(${aiUsage.inputUnits} + ${aiUsage.outputUnits}), 0)::float8`;

  const [totals] = await db
    .select({
      units,
      succeeded: sql<number>`count(*) filter (where ${aiUsage.status} = 'succeeded')::int`,
      failed: sql<number>`count(*) filter (where ${aiUsage.status} in ('failed','timed_out'))::int`,
      rejected: sql<number>`count(*) filter (where ${aiUsage.status} = 'rejected')::int`,
      inFlight: sql<number>`count(*) filter (where ${aiUsage.status} = 'reserved')::int`,
      estimate: sql<number>`coalesce(sum(${aiUsage.costEstimateMicros}) filter (where ${aiUsage.costActualMicros} is null), 0)::float8`,
      reconciled: sql<number>`coalesce(sum(${aiUsage.costActualMicros}), 0)::float8`,
      pending: sql<number>`count(*) filter (where ${aiUsage.status} = 'succeeded' and ${aiUsage.costActualMicros} is null)::int`,
    })
    .from(aiUsage)
    .where(inPeriod);

  const byFeature = await db
    .select({ featureKey: aiUsage.featureKey, units, requests: sql<number>`count(*)::int` })
    .from(aiUsage)
    .where(and(inPeriod, eq(aiUsage.status, "succeeded")))
    .groupBy(aiUsage.featureKey);
  const byModel = await db
    .select({ provider: sql<string>`${aiUsage.provider}`, model: sql<string>`${aiUsage.model}`, units, requests: sql<number>`count(*)::int` })
    .from(aiUsage)
    .where(and(inPeriod, eq(aiUsage.status, "succeeded")))
    .groupBy(aiUsage.provider, aiUsage.model);

  const [limits] = await db.select().from(aiTenantLimits).where(eq(aiTenantLimits.tenantId, ctx.tenantId));
  const cap = limits?.monthlyUnitCap ?? null;
  const used = totals?.units ?? 0;
  const usedPct = cap ? Math.round((used / cap) * 100) : null;
  return {
    period,
    totalUnits: used,
    requests: {
      succeeded: totals?.succeeded ?? 0,
      failed: totals?.failed ?? 0,
      rejected: totals?.rejected ?? 0,
      inFlight: totals?.inFlight ?? 0,
    },
    costEstimateMicros: totals?.estimate ?? 0,
    costReconciledMicros: totals?.reconciled ?? 0,
    pendingReconciliationCount: totals?.pending ?? 0,
    byFeature,
    byModel,
    cap: {
      monthlyUnitCap: cap,
      overagePolicy: limits?.overagePolicy ?? "block",
      alertThresholdPct: limits?.alertThresholdPct ?? 80,
      usedPct,
      thresholdReached: usedPct !== null && usedPct >= (limits?.alertThresholdPct ?? 80),
    },
  };
}

const limitsSchema = z.object({
  monthlyUnitCap: z.number().int().min(0).max(1_000_000_000_000).nullable(),
  alertThresholdPct: z.number().int().min(1).max(100),
});

/**
 * Sets the merchant cap. Overage stays "block": enabling paid overage needs an approved
 * billing arrangement (founder decision) and is intentionally not settable here.
 */
export async function setAiLimits(db: Db, ctx: TenantContext, input: z.input<typeof limitsSchema>): Promise<void> {
  authorize(ctx, "ai.manage");
  const parsed = limitsSchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  }
  await db.transaction(async (tx) => {
    await tx
      .insert(aiTenantLimits)
      .values({ tenantId: ctx.tenantId, ...parsed.data })
      .onConflictDoUpdate({ target: aiTenantLimits.tenantId, set: { ...parsed.data, updatedAt: new Date() } });
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      actorType: "user",
      actorId: ctx.userId,
      action: "ai.limits_changed",
      targetType: "tenant",
      targetId: ctx.tenantId,
      summary: parsed.data,
    });
  });
}
