/**
 * Usage ledger and limits for AI IMAGE calls (Product Studio, virtual try-on). They share the `ai_usage`
 * table with text calls so the Usage screen, estimated cost and the platform view cover them too.
 * Rows hold counts and categories only: never prompts, image bytes, shopper data or keys.
 */
import { and, eq, gte, lt, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { aiTenantLimits, aiUsage } from "@/server/db/schema";
import { DomainError } from "@/server/modules/errors";
import { newTraceId } from "@/server/security/crypto";
import { costMicros, findPricing } from "./pricing";
import { monthWindow } from "./service";

export const IMAGE_OPERATION = "image_edit";
/** Technical safety ceiling (AI images per organization per calendar month). NOT a commercial allowance. */
export const DEFAULT_IMAGE_MONTHLY_CAP = 200;

export function imageMonthlyCap(): number {
  const raw = Number(process.env.AI_IMAGE_MONTHLY_CAP);
  return Number.isSafeInteger(raw) && raw >= 0 ? raw : DEFAULT_IMAGE_MONTHLY_CAP;
}

/** Throws `limit_reached` when the organization may not start another AI image this month. Nothing is sent. */
export async function assertImageBudget(db: Db, tenantId: string, now = new Date()): Promise<void> {
  const { start, end } = monthWindow(now);
  const inMonth = and(eq(aiUsage.tenantId, tenantId), gte(aiUsage.requestedAt, start), lt(aiUsage.requestedAt, end), eq(aiUsage.status, "succeeded"));
  const [row] = await db
    .select({
      images: sql<number>`count(*) filter (where ${aiUsage.operation} = ${IMAGE_OPERATION})::int`,
      units: sql<number>`coalesce(sum(${aiUsage.inputUnits} + ${aiUsage.outputUnits}), 0)::float8`,
    })
    .from(aiUsage)
    .where(inMonth);
  const limitReached = new DomainError("limit_reached", "Your monthly AI limit has been reached. Nothing was sent to the AI provider and nothing was charged. Ask a workspace owner to review the limit.");
  if ((row?.images ?? 0) >= imageMonthlyCap()) throw limitReached;
  const [limits] = await db.select().from(aiTenantLimits).where(eq(aiTenantLimits.tenantId, tenantId)).limit(1);
  if (limits && limits.monthlyUnitCap !== null && limits.overagePolicy !== "allow" && (row?.units ?? 0) >= limits.monthlyUnitCap) throw limitReached;
}

export interface ImageUsageInput {
  tenantId: string;
  storeId: string;
  userId: string | null;
  /** Idempotency key, unique per tenant: a replay never meters twice. */
  requestId: string;
  featureKey: string;
  provider: string;
  model: string | null;
  ok: boolean;
  errorCategory?: string | null;
  inputUnits: number;
  outputUnits: number;
  now?: Date;
}

/** Writes one ledger row. Cost is an ESTIMATE from configured prices; with no price it stays empty ("unpriced"). */
export async function recordImageUsage(db: Db, input: ImageUsageInput): Promise<void> {
  const now = input.now ?? new Date();
  const price = input.ok && input.model ? await findPricing(db, input.provider, input.model, now) : null;
  await db
    .insert(aiUsage)
    .values({
      tenantId: input.tenantId,
      storeId: input.storeId,
      userId: input.userId,
      requestId: input.requestId,
      featureKey: input.featureKey,
      taskType: "image_generation",
      operation: IMAGE_OPERATION,
      provider: input.provider,
      model: input.model,
      status: input.ok ? "succeeded" : "failed",
      errorCategory: input.ok ? null : (input.errorCategory ?? "permanent"),
      inputUnits: input.ok ? input.inputUnits : 0,
      outputUnits: input.ok ? input.outputUnits : 0,
      costEstimateMicros: price ? costMicros(price, input.inputUnits, input.outputUnits) : null,
      currency: price?.currency ?? null,
      pricingId: price?.id ?? null,
      attempts: 1,
      traceId: newTraceId(),
      requestedAt: now,
      completedAt: now,
      metadata: { images: input.ok ? 1 : 0 },
    })
    .onConflictDoNothing({ target: [aiUsage.tenantId, aiUsage.requestId] });
}

/** Succeeded uses of one feature in one store since `since` (per-store daily caps). */
export async function countFeatureUses(db: Db, tenantId: string, storeId: string, featureKey: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(aiUsage)
    .where(and(eq(aiUsage.tenantId, tenantId), eq(aiUsage.storeId, storeId), eq(aiUsage.featureKey, featureKey), gte(aiUsage.requestedAt, since)));
  return row?.n ?? 0;
}
