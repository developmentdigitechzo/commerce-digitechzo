import { and, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { aiTenantLimits, aiUsage } from "@/server/db/schema";
import { recordAudit } from "@/server/modules/audit";
import { DomainError } from "@/server/modules/errors";
import { getStore } from "@/server/modules/stores";
import { zodFieldErrors } from "@/server/modules/validation";
import { newTraceId } from "@/server/security/crypto";
import { authorize, type Action, type TenantContext } from "@/server/tenancy/permissions";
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
const INT32_MAX = 2_147_483_647;
/** Rejected-request rows per tenant per minute before we stop writing more (ledger flood guard). */
const MAX_REJECTIONS_PER_MINUTE = 50;

const requestSchema = z.object({
  requestId: z.string().min(1).max(128).regex(/^[A-Za-z0-9._:-]+$/, "Use letters, numbers and . _ : - only."),
  featureKey: z.string().min(1).max(64).regex(/^[a-z0-9_.-]+$/),
  taskType: z.enum(TASK_TYPES),
  messages: z
    .array(z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string().min(1) }))
    .min(1)
    .max(50),
  storeId: z.uuid().nullish(),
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
  /** Concurrent in-flight requests allowed per tenant (per process). */
  tenantConcurrency?: number;
  /** Whole-request deadline; also the reservation lease. */
  totalDeadlineMs?: number;
  /**
   * Safety ceiling (tokens/month) for tenants with no configured cap. A technical guard, NOT a
   * commercial allowance. A tenant is never unlimited by omission.
   */
  platformDefaultCap?: number;
  /**
   * Skip the monthly unit cap for this service instance. ONLY for engines that cost the platform nothing:
   * the built-in rules engine (0 units) and a merchant's own provider key (the merchant pays their provider).
   * Usage is still written to the ledger.
   */
  capExempt?: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export function monthWindow(now: Date): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}

/** Abandoned reservations (crash, lost DB write) are closed so they stop blocking the cap. */
export async function sweepStaleReservations(db: Db, now = new Date()): Promise<number> {
  const swept = await db
    .update(aiUsage)
    .set({
      status: "failed",
      errorCategory: "abandoned",
      reservedUnits: 0,
      completedAt: now,
      metadata: { billable_unknown: true, note: "reservation lease expired; reconcile against provider usage" },
    })
    .where(and(eq(aiUsage.status, "reserved"), lt(aiUsage.reservedUntil, now)))
    .returning({ id: aiUsage.id });
  return swept.length;
}

/** Never lets a raw DB/driver error (SQL text) reach callers. */
function safeFail(traceId: string, e: unknown): DomainError {
  console.error(`[${traceId}] AI ledger write failed`, e);
  return new DomainError("unavailable", `The AI request could not be recorded. Please retry. Reference ${traceId}.`);
}

/**
 * The shared AI layer. Features call `invoke`; nothing outside this folder talks to a provider.
 * Every call is tenant-attributed, idempotent, capped and written to the usage ledger.
 */
export class AiService {
  readonly breaker: CircuitBreaker;
  private readonly providers: Map<string, ProviderAdapter>;
  private readonly inflight = new Map<string, number>();
  private readonly o: Required<
    Pick<AiServiceOptions, "timeoutMs" | "maxRetries" | "tenantConcurrency" | "totalDeadlineMs" | "platformDefaultCap">
  > &
    Pick<AiServiceOptions, "routing" | "sleep" | "now" | "capExempt">;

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
      totalDeadlineMs: opts.totalDeadlineMs ?? 120_000,
      platformDefaultCap: opts.platformDefaultCap ?? 50_000,
      sleep: opts.sleep,
      now: opts.now,
      capExempt: opts.capExempt,
    };
  }

  private now() {
    return this.o.now?.() ?? new Date();
  }

  /**
   * `opts.permission` lets a feature with its own permission (the assistant: "assistant.use") reuse the
   * gateway without granting the broader "ai.use". Default stays "ai.use".
   */
  async invoke(ctx: TenantContext, input: AiTaskRequest, opts: { permission?: Action } = {}): Promise<AiResponse> {
    authorize(ctx, opts.permission ?? "ai.use");
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) {
      throw new DomainError("validation", "The AI request is invalid.", zodFieldErrors(parsed.error));
    }
    const req = parsed.data as AiTaskRequest;
    const totalChars = req.messages.reduce((n, m) => n + m.content.length, 0);
    if (totalChars > MAX_TOTAL_CHARS) {
      throw new DomainError("validation", `The AI request is too large (max ${MAX_TOTAL_CHARS} characters).`);
    }

    // Claim a concurrency slot SYNCHRONOUSLY (no await between check and increment), release in finally.
    const active = this.inflight.get(ctx.tenantId) ?? 0;
    if (active >= this.o.tenantConcurrency) {
      throw new DomainError("rate_limited", "Too many AI requests are running at once. Try again shortly.");
    }
    this.inflight.set(ctx.tenantId, active + 1);
    try {
      return await this.invokeAdmitted(ctx, req);
    } finally {
      const cur = this.inflight.get(ctx.tenantId) ?? 1;
      if (cur <= 1) this.inflight.delete(ctx.tenantId);
      else this.inflight.set(ctx.tenantId, cur - 1);
    }
  }

  private async invokeAdmitted(ctx: TenantContext, req: AiTaskRequest): Promise<AiResponse> {
    if (req.storeId) await getStore(this.db, ctx, req.storeId); // tenant-scoped; foreign store -> not_found

    const traceId = newTraceId();
    const messages = req.messages.map((m) => ({ ...m, content: redact(m.content).text }));
    // Conservative estimate (UTF-8 bytes / 3) so non-Latin scripts are not under-reserved.
    const inputEstimate = Math.ceil(messages.reduce((n, m) => n + Buffer.byteLength(m.content, "utf8"), 0) / 3);
    const maxOut = req.maxOutputTokens ?? DEFAULT_MAX_OUTPUT;
    const now = this.now();

    const candidates = selectCandidates(
      req,
      this.providers,
      this.o.routing,
      (id) => this.breaker.isAvailable(id, now.getTime()),
      inputEstimate + maxOut,
    );

    const rowId = await this.admit(ctx, req, traceId, inputEstimate + maxOut, candidates.length > 0, now);
    return this.run(ctx, req, messages, candidates, rowId, traceId, inputEstimate, maxOut, now.getTime());
  }

  /**
   * Atomically: lock the tenant's limit row, reject replays, enforce the monthly cap, and
   * reserve units. Serialised per tenant so concurrent requests cannot jointly exceed the cap.
   * A failed/rejected request id may be retried (the same row is re-admitted); a succeeded or
   * in-flight one is a conflict and is never metered twice.
   */
  private async admit(
    ctx: TenantContext,
    req: AiTaskRequest,
    traceId: string,
    reserve: number,
    hasCandidates: boolean,
    now: Date,
  ): Promise<string> {
    type Outcome = { rowId: string } | { error: DomainError };
    const outcome = await this.db.transaction(async (tx): Promise<Outcome> => {
      await tx.insert(aiTenantLimits).values({ tenantId: ctx.tenantId }).onConflictDoNothing();
      const [limits] = await tx
        .select()
        .from(aiTenantLimits)
        .where(eq(aiTenantLimits.tenantId, ctx.tenantId))
        .for("update");

      const [existing] = await tx
        .select({ id: aiUsage.id, status: aiUsage.status, reservedUntil: aiUsage.reservedUntil })
        .from(aiUsage)
        .where(and(eq(aiUsage.tenantId, ctx.tenantId), eq(aiUsage.requestId, req.requestId)))
        .limit(1);
      const stillLeased = existing?.status === "reserved" && existing.reservedUntil && existing.reservedUntil > now;
      if (existing && (existing.status === "succeeded" || stillLeased)) {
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
        if (existing) {
          await tx
            .update(aiUsage)
            .set({ status: "rejected", errorCategory, reservedUnits: 0, reservedUntil: null, completedAt: now, traceId })
            .where(eq(aiUsage.id, existing.id));
        } else {
          const [recent] = await tx
            .select({ n: sql<number>`count(*)::int` })
            .from(aiUsage)
            .where(
              and(
                eq(aiUsage.tenantId, ctx.tenantId),
                eq(aiUsage.status, "rejected"),
                gte(aiUsage.requestedAt, new Date(now.getTime() - 60_000)),
              ),
            );
          if ((recent?.n ?? 0) >= MAX_REJECTIONS_PER_MINUTE) {
            return { error: new DomainError("rate_limited", "Too many rejected AI requests. Slow down.") };
          }
          await tx.insert(aiUsage).values({ ...base, status: "rejected", errorCategory, completedAt: now });
        }
        return { error };
      };

      if (!hasCandidates) {
        return reject(
          "no_eligible_provider",
          new DomainError("unavailable", "No AI provider is currently available for this request. Your work is not lost; try again later."),
        );
      }

      // Never unlimited by omission: no configured cap means the platform safety cap applies.
      const cap = limits?.monthlyUnitCap ?? this.o.platformDefaultCap;
      if (limits?.overagePolicy !== "allow" && !this.o.capExempt) {
        const { start, end } = monthWindow(now);
        const [row] = await tx
          .select({
            used: sql<number>`coalesce(sum(case when ${aiUsage.status} = 'succeeded' and coalesce(${aiUsage.metadata}->>'billing', '') <> 'merchant_key' then ${aiUsage.inputUnits} + ${aiUsage.outputUnits} when ${aiUsage.status} = 'reserved' and ${aiUsage.reservedUntil} > ${now} then ${aiUsage.reservedUnits} else 0 end), 0)::float8`,
          })
          .from(aiUsage)
          .where(
            and(
              eq(aiUsage.tenantId, ctx.tenantId),
              gte(aiUsage.requestedAt, start),
              lt(aiUsage.requestedAt, end),
              existing ? sql`${aiUsage.id} <> ${existing.id}` : undefined,
            ),
          );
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

      const lease = new Date(now.getTime() + this.o.totalDeadlineMs + 5_000);
      if (existing) {
        await tx
          .update(aiUsage)
          .set({
            ...base,
            status: "reserved",
            errorCategory: null,
            reservedUnits: reserve,
            reservedUntil: lease,
            completedAt: null,
            attempts: 0,
          })
          .where(eq(aiUsage.id, existing.id));
        return { rowId: existing.id };
      }
      const [inserted] = await tx
        .insert(aiUsage)
        .values({ ...base, status: "reserved", reservedUnits: reserve, reservedUntil: lease })
        .returning({ id: aiUsage.id });
      return { rowId: inserted!.id };
    });
    if ("error" in outcome) throw outcome.error;
    return outcome.rowId;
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
    startedAt: number,
  ): Promise<AiResponse> {
    const first = candidates[0]!;
    let last: Candidate = first;
    let attempts = 0;
    let lastError: ProviderError | null = null;
    let ceilingSkips = 0;
    let result: ProviderResult | null = null;
    let used: Candidate = first;
    let usedPrice: PriceRow | null = null;

    try {
      outer: for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i]!;
        const price = await findPricing(this.db, cand.provider.id, cand.model, this.now());

        // Hard per-request cost ceiling: an unknown price cannot prove the ceiling, so skip.
        if (req.maxCostMicros !== undefined) {
          const worst = price ? costMicros(price, inputEstimate, maxOut) : Infinity;
          if (worst > req.maxCostMicros) {
            ceilingSkips++;
            continue;
          }
        }

        for (let retry = 0; retry <= this.o.maxRetries; retry++) {
          if (this.now().getTime() - startedAt > this.o.totalDeadlineMs) {
            lastError ??= new ProviderError("timeout", "Request deadline exceeded.");
            break outer;
          }
          attempts++;
          last = cand;
          try {
            // ONLY the provider call is inside this try: a ledger/DB failure must never re-call a billed provider.
            result = await this.callProvider(cand, messages, maxOut);
            used = cand;
            usedPrice = price;
            this.breaker.recordSuccess(cand.provider.id);
            break outer;
          } catch (e) {
            // Unknown exceptions are not provider-health signals and are not retried.
            const err = e instanceof ProviderError ? e : new ProviderError("permanent", "Unexpected provider failure.");
            lastError = err;
            if (err.retryable) this.breaker.recordFailure(cand.provider.id, this.now().getTime());
            if (!err.retryable) break outer; // permanent / policy / malformed: neither retry nor fall back
            if (retry < this.o.maxRetries) await this.backoff(retry);
          }
        }
      }
    } catch (e) {
      await this.closeRow(rowId, ctx, "failed", "internal", attempts, last, traceId, e);
      throw safeFail(traceId, e);
    }

    if (result) return this.finish(ctx, rowId, req, traceId, used, first, usedPrice, result, attempts, maxOut);

    const category = lastError?.category ?? (ceilingSkips > 0 ? "cost_ceiling" : "no_eligible_provider");
    await this.closeRow(
      rowId,
      ctx,
      lastError?.category === "timeout" ? "timed_out" : lastError ? "failed" : "rejected",
      category,
      attempts,
      last,
      traceId,
      null,
      lastError?.category === "timeout",
    );
    throw new DomainError(
      lastError ? "unavailable" : "limit_reached",
      lastError
        ? "The AI provider could not complete this request. Nothing was changed. You can retry."
        : "No provider fits this request's cost ceiling.",
    );
  }

  /** Records a non-success outcome. Never throws raw DB errors; retries the write a few times. */
  private async closeRow(
    rowId: string,
    ctx: TenantContext,
    status: "failed" | "timed_out" | "rejected",
    errorCategory: string,
    attempts: number,
    last: Candidate,
    traceId: string,
    cause: unknown,
    billableUnknown = false,
  ): Promise<void> {
    for (let i = 0; i < 3; i++) {
      try {
        await this.db
          .update(aiUsage)
          .set({
            status,
            errorCategory,
            reservedUnits: 0,
            reservedUntil: null,
            attempts,
            provider: last.provider.id,
            model: last.model,
            completedAt: this.now(),
            metadata: billableUnknown ? { billable_unknown: true } : {},
          })
          .where(and(eq(aiUsage.id, rowId), eq(aiUsage.tenantId, ctx.tenantId)));
        return;
      } catch (e) {
        console.error(`[${traceId}] could not close ledger row (try ${i + 1})`, e ?? cause);
      }
    }
    // Row stays 'reserved'; its lease expiry + sweeper will close it as abandoned.
  }

  private async finish(
    ctx: TenantContext,
    rowId: string,
    req: AiTaskRequest,
    traceId: string,
    used: Candidate,
    first: Candidate,
    price: PriceRow | null,
    result: ProviderResult,
    attempts: number,
    maxOut: number,
  ): Promise<AiResponse> {
    const fallbackUsed = used.provider.id !== first.provider.id;
    const cost = price ? costMicros(price, result.inputUnits, result.outputUnits) : null;
    const values = {
      status: "succeeded" as const,
      provider: used.provider.id,
      model: used.model,
      inputUnits: result.inputUnits,
      outputUnits: result.outputUnits,
      reservedUnits: 0,
      reservedUntil: null,
      costEstimateMicros: cost,
      currency: price?.currency ?? null,
      pricingId: price?.id ?? null,
      fallbackFrom: fallbackUsed ? first.provider.id : null,
      fallbackTo: fallbackUsed ? used.provider.id : null,
      attempts,
      completedAt: this.now(),
      metadata: {
        pricing: price ? "configured" : "unavailable",
        ...(used.provider.usageMetadata ?? {}),
        ...(result.outputUnits > maxOut ? { output_over_limit: true } : {}),
      },
    };
    // Persist BEFORE reporting success (unrecorded success = unmetered spend). Retry only the
    // DB write — the provider is NEVER called again once it has succeeded.
    let persisted = false;
    for (let i = 0; i < 3 && !persisted; i++) {
      try {
        await this.db.update(aiUsage).set(values).where(and(eq(aiUsage.id, rowId), eq(aiUsage.tenantId, ctx.tenantId)));
        persisted = true;
      } catch (e) {
        if (i === 2) throw safeFail(traceId, e);
        await this.backoff(i);
      }
    }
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
      const units = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= INT32_MAX;
      const ok = typeof result?.text === "string" && result.text.length > 0 && units(result.inputUnits) && units(result.outputUnits);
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
  costByCurrency: { currency: string; estimateMicros: number; reconciledMicros: number }[];
  /** Succeeded requests with no configured price: usage is counted, cost is unknown (not zero). */
  unpricedRequests: number;
  /** Units currently reserved by in-flight requests (counted against the cap, not yet usage). */
  reservedUnits: number;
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
      unpriced: sql<number>`count(*) filter (where ${aiUsage.status} = 'succeeded' and ${aiUsage.costEstimateMicros} is null)::int`,
      reserved: sql<number>`coalesce(sum(${aiUsage.reservedUnits}) filter (where ${aiUsage.status} = 'reserved' and ${aiUsage.reservedUntil} > ${now}), 0)::float8`,
      pending: sql<number>`count(*) filter (where ${aiUsage.status} = 'succeeded' and ${aiUsage.costActualMicros} is null)::int`,
    })
    .from(aiUsage)
    .where(inPeriod);

  const costs = await db
    .select({
      currency: sql<string>`${aiUsage.currency}`,
      estimate: sql<number>`coalesce(sum(${aiUsage.costEstimateMicros}) filter (where ${aiUsage.costActualMicros} is null), 0)::float8`,
      reconciled: sql<number>`coalesce(sum(${aiUsage.costActualMicros}), 0)::float8`,
    })
    .from(aiUsage)
    .where(and(inPeriod, sql`${aiUsage.currency} is not null`))
    .groupBy(aiUsage.currency);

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
  const threshold = limits?.alertThresholdPct ?? 80;
  const usedPct = cap !== null && cap > 0 ? Math.round((used / cap) * 100) : null;
  const thresholdReached = cap !== null && (cap === 0 || (used / cap) * 100 >= threshold);
  return {
    period,
    totalUnits: used,
    requests: {
      succeeded: totals?.succeeded ?? 0,
      failed: totals?.failed ?? 0,
      rejected: totals?.rejected ?? 0,
      inFlight: totals?.inFlight ?? 0,
    },
    costByCurrency: costs.map((c) => ({ currency: c.currency, estimateMicros: c.estimate, reconciledMicros: c.reconciled })),
    unpricedRequests: totals?.unpriced ?? 0,
    reservedUnits: totals?.reserved ?? 0,
    pendingReconciliationCount: totals?.pending ?? 0,
    byFeature,
    byModel,
    cap: {
      monthlyUnitCap: cap,
      overagePolicy: limits?.overagePolicy ?? "block",
      alertThresholdPct: limits?.alertThresholdPct ?? 80,
      usedPct,
      thresholdReached,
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
