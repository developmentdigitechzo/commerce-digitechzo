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

/** Units held for one image while it is being made: a cautious technical estimate, replaced by the real count. */
export const IMAGE_RESERVE_UNITS = 4_000;

export function imageMonthlyCap(): number {
  const raw = Number(process.env.AI_IMAGE_MONTHLY_CAP);
  return Number.isSafeInteger(raw) && raw >= 0 ? raw : DEFAULT_IMAGE_MONTHLY_CAP;
}

/** Throws `limit_reached` when the organization may not start another AI image this month. Nothing is sent. */
export async function assertImageBudget(db: Db, tenantId: string, now = new Date()): Promise<void> {
  const { start, end } = monthWindow(now);
  const inMonth = and(eq(aiUsage.tenantId, tenantId), gte(aiUsage.requestedAt, start), lt(aiUsage.requestedAt, end));
  const live = sql`(${aiUsage.status} = 'reserved' and ${aiUsage.reservedUntil} > ${now})`;
  const [row] = await db
    .select({
      images: sql<number>`count(*) filter (where ${aiUsage.operation} = ${IMAGE_OPERATION} and (${aiUsage.status} = 'succeeded' or ${live}))::int`,
      // Same rule as text admission (service.ts): finished work not billed to the merchant's key, plus live reservations.
      units: sql<number>`coalesce(sum(case when ${aiUsage.status} = 'succeeded' and coalesce(${aiUsage.metadata}->>'billing', '') <> 'merchant_key' then ${aiUsage.inputUnits} + ${aiUsage.outputUnits} when ${live} then ${aiUsage.reservedUnits} else 0 end), 0)::float8`,
    })
    .from(aiUsage)
    .where(inMonth);
  const limitReached = new DomainError("limit_reached", "Your monthly AI limit has been reached. Nothing was sent to the AI provider and nothing was charged. Ask a workspace owner to review the limit.");
  if ((row?.images ?? 0) >= imageMonthlyCap()) throw limitReached;
  const [limits] = await db.select().from(aiTenantLimits).where(eq(aiTenantLimits.tenantId, tenantId)).limit(1);
  if (limits && limits.monthlyUnitCap !== null && limits.overagePolicy !== "allow" && (row?.units ?? 0) + IMAGE_RESERVE_UNITS > limits.monthlyUnitCap) throw limitReached;
}

/** Serialises AI admissions (image and text: both lock this row) of one organization until the transaction ends. */
export async function lockImageAdmission(tx: Db, tenantId: string): Promise<void> {
  await tx.insert(aiTenantLimits).values({ tenantId }).onConflictDoNothing();
  await tx.select({ id: aiTenantLimits.tenantId }).from(aiTenantLimits).where(eq(aiTenantLimits.tenantId, tenantId)).for("update");
}

/** Longer than any provider timeout plus processing; an expired reservation stops counting and is swept. */
const RESERVE_MS = 180_000;

/**
 * Admits one AI image call: checks the limits and writes a "reserved" ledger row under a per-organization lock,
 * so parallel requests cannot jointly pass a cap. `recordImageUsage` with the same request id settles the row.
 */
export async function reserveImageUse(
  db: Db,
  r: Pick<ImageUsageInput, "tenantId" | "storeId" | "userId" | "requestId" | "featureKey" | "provider">,
  opts: { now?: Date; daily?: { since: Date; cap: number } } = {},
): Promise<void> {
  const now = opts.now ?? new Date();
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await lockImageAdmission(t, r.tenantId);
    if (opts.daily && (await countFeatureUses(t, r.tenantId, r.storeId, r.featureKey, opts.daily.since)) >= opts.daily.cap) {
      throw new DomainError("limit_reached", "The daily limit for this feature has been reached. Nothing was sent to the AI provider.");
    }
    await assertImageBudget(t, r.tenantId, now);
    const held = await t
      .insert(aiUsage)
      .values({ ...r, taskType: "image_generation", operation: IMAGE_OPERATION, status: "reserved", reservedUnits: IMAGE_RESERVE_UNITS, reservedUntil: new Date(now.getTime() + RESERVE_MS), traceId: newTraceId(), requestedAt: now, metadata: { images: 0 } })
      .onConflictDoNothing({ target: [aiUsage.tenantId, aiUsage.requestId] })
      .returning({ id: aiUsage.id });
    // Without its own ledger row a call would never be counted, so it must not happen.
    if (held.length === 0) throw new DomainError("conflict", "This AI image request was already used. Try again.");
  });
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
  const settled = {
      provider: input.provider,
      model: input.model,
      status: input.ok ? ("succeeded" as const) : ("failed" as const),
      errorCategory: input.ok ? null : (input.errorCategory ?? "permanent"),
      inputUnits: input.ok ? input.inputUnits : 0,
      outputUnits: input.ok ? input.outputUnits : 0,
      costEstimateMicros: price ? costMicros(price, input.inputUnits, input.outputUnits) : null,
      currency: price?.currency ?? null,
      pricingId: price?.id ?? null,
      attempts: 1,
      reservedUnits: 0,
      reservedUntil: null,
      completedAt: now,
      metadata: { images: input.ok ? 1 : 0 },
  };
  await db
    .insert(aiUsage)
    .values({
      ...settled,
      tenantId: input.tenantId,
      storeId: input.storeId,
      userId: input.userId,
      requestId: input.requestId,
      featureKey: input.featureKey,
      taskType: "image_generation",
      operation: IMAGE_OPERATION,
      traceId: newTraceId(),
      requestedAt: now,
    })
    // Settles this call's own reservation (even one swept as abandoned); a settled row is never rewritten.
    .onConflictDoUpdate({
      target: [aiUsage.tenantId, aiUsage.requestId],
      set: settled,
      setWhere: sql`${aiUsage.status} = 'reserved' or ${aiUsage.errorCategory} = 'abandoned'`,
    });
}

/** Calls (reserved, succeeded or failed) of one feature in one store since `since` (per-store daily caps). */
export async function countFeatureUses(db: Db, tenantId: string, storeId: string, featureKey: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(aiUsage)
    .where(and(eq(aiUsage.tenantId, tenantId), eq(aiUsage.storeId, storeId), eq(aiUsage.featureKey, featureKey), gte(aiUsage.requestedAt, since)));
  return row?.n ?? 0;
}
