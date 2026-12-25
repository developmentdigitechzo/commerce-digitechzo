/**
 * Product Studio: one uploaded photo in, several candidate images out, the merchant picks.
 *
 * - A job is a persisted operation. Statuses are real: queued, in_progress, completed,
 *   partially_completed, failed, needs_attention. A refresh shows the same state.
 * - Work is bounded: one item per `runNextStudioItem` call, at most STUDIO_TENANT_CONCURRENCY items in
 *   flight per organization, at most MAX_ATTEMPTS tries per item, a lease so a crashed request is retried.
 * - Idempotent: the same idempotency key in a store returns the same job; an item produces at most one image.
 * - Product accuracy: the original is a protected asset and is never changed. Results are separate
 *   candidates that stay private and unattached until the merchant chooses them. Each result records
 *   where it came from (source photo, provider, model, direction, time).
 * - The default `local` provider is not AI and costs nothing. AI providers run only when the organization
 *   has a configured image provider, respect the monthly limit, and are written to the AI usage ledger.
 */
import { and, asc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { assertImageBudget, lockImageAdmission, recordImageUsage, reserveImageUse } from "@/server/ai/image-usage";
import { resolveTenantAiProvider } from "@/server/ai/tenant-provider";
import type { Db } from "@/server/db/factory";
import { mediaAssets, studioJobItems, studioJobs, type StudioItemStatus, type StudioJob, type StudioJobItem, type StudioJobStatus } from "@/server/db/schema";
import { normaliseImage } from "@/server/media/image";
import { imageProviderFor } from "@/server/studio/http";
import { LOCAL_DIRECTIONS, localStudioProvider } from "@/server/studio/local";
import { StudioProviderError, type ImageStudioProvider, type StudioDirection } from "@/server/studio/types";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError, isDomainError } from "./errors";
import { resolveIndustryAi } from "./industry-ai";
import { assertStorageRoom, getMediaMany, readAssetBytes, storeAsset, type MediaView } from "./media";
import { getStore } from "./stores";
import { latestVersion } from "./template-provision";

export const STUDIO_TENANT_CONCURRENCY = 2;
export const MAX_ATTEMPTS = 2;
export const MAX_AI_DIRECTIONS_PER_JOB = 5;
const LEASE_MS = 120_000;
const PROVIDER_TIMEOUT_MS = 90_000;
export const STUDIO_FEATURE_KEY = "studio.image";

type Scoped = { tenantId: string; storeId: string };

/** Template lineage ids of a store ("base" when no configuration version exists yet). */
export async function storeLineage(db: Db, tenantId: string, storeId: string): Promise<string[]> {
  const v = await latestVersion(db, tenantId, storeId);
  const ids = v?.snapshot?.lineage?.map((l) => l.id) ?? [];
  return ids.length ? ids : ["base"];
}

export interface StudioOptions {
  local: { label: "Enhanced"; directions: StudioDirection[] };
  ai: { label: "AI generated"; configured: boolean; providerId: string | null; directions: Omit<StudioDirection, "prompt">[] };
  industryName: string;
}

export async function getStudioOptions(db: Db, ctx: TenantContext, storeId: string): Promise<StudioOptions> {
  authorize(ctx, "catalogue.read");
  const store = await getStore(db, ctx, storeId);
  const industry = resolveIndustryAi(await storeLineage(db, ctx.tenantId, store.id));
  const res = await resolveTenantAiProvider(db, ctx, "image");
  return {
    local: { label: "Enhanced", directions: [...LOCAL_DIRECTIONS] },
    ai: {
      label: "AI generated",
      configured: res.configured,
      providerId: res.configured ? imageProviderFor(res).id : null,
      // Prompts stay on the server.
      directions: industry.studioDirections.map(({ key, label, description }) => ({ key, label, description })),
    },
    industryName: industry.industryName,
  };
}

/* ------------------------------------------------------------------ views */

export interface StudioItemView {
  id: string;
  direction: string;
  label: string;
  status: StudioItemStatus;
  errorCategory: string | null;
  result: MediaView | null;
}

export interface StudioJobView {
  id: string;
  status: StudioJobStatus;
  provider: string;
  /** "Enhanced" for the local provider, "AI generated" otherwise. */
  resultLabel: string;
  attentionReason: string | null;
  sourceAssetId: string;
  items: StudioItemView[];
  counts: { total: number; completed: number; failed: number; pending: number };
  /** True while a caller should keep calling run. */
  hasWork: boolean;
  updatedAt: Date;
}

async function loadJob(db: Db, s: Scoped, jobId: string): Promise<StudioJob> {
  if (!z.uuid().safeParse(jobId).success) throw new DomainError("not_found", "Studio job not found.");
  const [job] = await db.select().from(studioJobs).where(and(eq(studioJobs.tenantId, s.tenantId), eq(studioJobs.storeId, s.storeId), eq(studioJobs.id, jobId))).limit(1);
  if (!job) throw new DomainError("not_found", "Studio job not found.");
  return job;
}

const itemsOf = (db: Db, s: Scoped, jobId: string): Promise<StudioJobItem[]> =>
  db.select().from(studioJobItems).where(and(eq(studioJobItems.tenantId, s.tenantId), eq(studioJobItems.storeId, s.storeId), eq(studioJobItems.jobId, jobId))).orderBy(asc(studioJobItems.position));

async function viewOf(db: Db, ctx: TenantContext, job: StudioJob): Promise<StudioJobView> {
  const items = await itemsOf(db, job, job.id);
  const media = await getMediaMany(db, ctx, job.storeId, items.map((i) => i.resultAssetId).filter((x): x is string => !!x));
  const byId = new Map(media.map((m) => [m.id, m]));
  const completed = items.filter((i) => i.status === "completed").length;
  const failed = items.filter((i) => i.status === "failed").length;
  const pending = items.length - completed - failed;
  return {
    id: job.id,
    status: job.status,
    provider: job.provider,
    resultLabel: job.provider === "local" ? "Enhanced" : "AI generated",
    attentionReason: job.attentionReason,
    sourceAssetId: job.sourceAssetId,
    items: items.map((i) => ({ id: i.id, direction: i.direction, label: i.directionLabel, status: i.status, errorCategory: i.errorCategory, result: i.resultAssetId ? (byId.get(i.resultAssetId) ?? null) : null })),
    counts: { total: items.length, completed, failed, pending },
    hasWork: pending > 0 && job.status !== "needs_attention",
    updatedAt: job.updatedAt,
  };
}

export async function getStudioJob(db: Db, ctx: TenantContext, storeId: string, jobId: string): Promise<StudioJobView> {
  authorize(ctx, "catalogue.read");
  const store = await getStore(db, ctx, storeId);
  return viewOf(db, ctx, await loadJob(db, { tenantId: ctx.tenantId, storeId: store.id }, jobId));
}

/* ------------------------------------------------------------------ start */

const startSchema = z.object({
  sourceAssetId: z.uuid(),
  idempotencyKey: z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/),
  mode: z.enum(["local", "ai"]),
  /** AI only: which pack directions to make. Defaults to all (bounded). */
  directions: z.array(z.string().max(60)).max(MAX_AI_DIRECTIONS_PER_JOB).optional(),
});
export type StartStudioInput = z.input<typeof startSchema>;

export async function startStudioJob(db: Db, ctx: TenantContext, storeId: string, input: StartStudioInput): Promise<StudioJobView> {
  authorize(ctx, "creative.use");
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "The Product Studio works for stores created here.");
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) throw new DomainError("validation", "That studio request was not valid. Refresh and try again.");
  const data = parsed.data;
  const s = { tenantId: ctx.tenantId, storeId: store.id };

  const [existing] = await db.select().from(studioJobs).where(and(eq(studioJobs.tenantId, s.tenantId), eq(studioJobs.storeId, s.storeId), eq(studioJobs.idempotencyKey, data.idempotencyKey))).limit(1);
  const packDirections = async () => resolveIndustryAi(await storeLineage(db, ctx.tenantId, store.id)).studioDirections.slice(0, MAX_AI_DIRECTIONS_PER_JOB);
  const replay = async (job: StudioJob) => {
    // The same key must mean the same request; otherwise the merchant would be shown another photo's results.
    const sameDirections = async () => {
      if (data.mode === "local") return true;
      const wanted = data.directions?.length ? [...new Set(data.directions)] : (await packDirections()).map((d) => d.key);
      const made = (await itemsOf(db, s, job.id)).map((i) => i.direction).sort().join();
      return made === wanted.sort().join();
    };
    if (job.sourceAssetId !== data.sourceAssetId || (job.provider === "local") !== (data.mode === "local") || !(await sameDirections())) {
      throw new DomainError("conflict", "That studio request was already used for a different photo or style. Refresh and try again.");
    }
    return viewOf(db, ctx, job);
  };
  if (existing) return replay(existing);

  const [source] = await db.select().from(mediaAssets).where(and(eq(mediaAssets.tenantId, s.tenantId), eq(mediaAssets.storeId, s.storeId), eq(mediaAssets.id, data.sourceAssetId))).limit(1);
  if (!source) throw new DomainError("not_found", "Photo not found.");
  if (source.kind !== "original") throw new DomainError("validation", "Start from a photo you uploaded, not from a studio result.");

  let provider = "local";
  let directions: StudioDirection[] = [...LOCAL_DIRECTIONS];
  if (data.mode === "ai") {
    const res = await resolveTenantAiProvider(db, ctx, "image");
    if (!res.configured) throw new DomainError("unavailable", "AI images need an AI key that supports images. Nothing was sent. You can use the photo enhancements now.");
    await assertImageBudget(db, ctx.tenantId, { merchantKey: res.source === "tenant" });
    provider = imageProviderFor(res).id;
    const pack = resolveIndustryAi(await storeLineage(db, ctx.tenantId, store.id)).studioDirections;
    if (data.directions?.some((key) => !pack.some((d) => d.key === key))) throw new DomainError("validation", "One of the chosen styles is not available for this store. Refresh and choose again.");
    directions = data.directions?.length ? pack.filter((d) => data.directions!.includes(d.key)) : await packDirections();
    if (directions.length === 0) throw new DomainError("validation", "Choose at least one creative direction.");
  }

  const job = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(studioJobs)
      .values({ ...s, sourceAssetId: source.id, provider, idempotencyKey: data.idempotencyKey, createdBy: ctx.userId })
      .onConflictDoNothing({ target: [studioJobs.storeId, studioJobs.idempotencyKey] })
      .returning();
    if (!row) return null;
    await tx.insert(studioJobItems).values(directions.map((d, i) => ({ ...s, jobId: row.id, position: i, direction: d.key, directionLabel: d.label })));
    await recordAudit(tx as unknown as Db, { tenantId: s.tenantId, storeId: s.storeId, actorType: "user", actorId: ctx.userId, action: "studio.job_started", targetType: "studio_job", targetId: row.id, summary: { provider, items: directions.length } });
    return row;
  });
  if (!job) {
    const [again] = await db.select().from(studioJobs).where(and(eq(studioJobs.tenantId, s.tenantId), eq(studioJobs.storeId, s.storeId), eq(studioJobs.idempotencyKey, data.idempotencyKey))).limit(1);
    if (!again) throw new DomainError("conflict", "That studio request is already in use. Refresh and try again.");
    return replay(again);
  }
  return viewOf(db, ctx, job);
}

/* -------------------------------------------------------------------- run */

/** Derives and saves the job status from its items. */
async function settleJob(db: Db, job: StudioJob, attention?: string | null): Promise<StudioJob> {
  const items = await itemsOf(db, job, job.id);
  const completed = items.filter((i) => i.status === "completed").length;
  const failed = items.filter((i) => i.status === "failed").length;
  const pending = items.length - completed - failed;
  let status: StudioJobStatus;
  if (pending > 0) status = attention ? "needs_attention" : completed + failed > 0 || items.some((i) => i.status === "in_progress") ? "in_progress" : "queued";
  else status = failed === 0 ? "completed" : completed === 0 ? "failed" : "partially_completed";
  const now = new Date();
  const [row] = await db
    .update(studioJobs)
    .set({ status, attentionReason: status === "needs_attention" ? (attention ?? job.attentionReason) : null, updatedAt: now, completedAt: pending === 0 ? now : null })
    .where(and(eq(studioJobs.tenantId, job.tenantId), eq(studioJobs.storeId, job.storeId), eq(studioJobs.id, job.id)))
    .returning();
  return row!;
}

async function providerForJob(db: Db, ctx: TenantContext, job: StudioJob): Promise<{ provider: ImageStudioProvider; merchantKey: boolean } | null> {
  if (job.provider === "local") return { provider: localStudioProvider, merchantKey: false };
  const res = await resolveTenantAiProvider(db, ctx, "image");
  if (!res.configured) return null;
  const p = imageProviderFor(res);
  return p.id === job.provider ? { provider: p, merchantKey: res.source === "tenant" } : null;
}

async function directionFor(db: Db, job: StudioJob, key: string): Promise<StudioDirection | null> {
  if (job.provider === "local") return LOCAL_DIRECTIONS.find((d) => d.key === key) ?? null;
  return resolveIndustryAi(await storeLineage(db, job.tenantId, job.storeId)).studioDirections.find((d) => d.key === key) ?? null;
}

/**
 * Processes at most ONE queued item of the job and returns the job as it is now. Safe to call repeatedly
 * and concurrently: an item is claimed atomically, and callers beyond the per-organization concurrency
 * limit get the current state back without starting work.
 */
export async function runNextStudioItem(db: Db, ctx: TenantContext, storeId: string, jobId: string, opts: { now?: Date } = {}): Promise<StudioJobView> {
  authorize(ctx, "creative.use");
  const store = await getStore(db, ctx, storeId);
  const s = { tenantId: ctx.tenantId, storeId: store.id };
  let job = await loadJob(db, s, jobId);
  const now = opts.now ?? new Date();

  const claimed = await db.transaction(async (tx) => {
    await lockImageAdmission(tx as unknown as Db, s.tenantId); // makes the concurrency count below exact
    const [busy] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(studioJobItems)
      .where(and(eq(studioJobItems.tenantId, s.tenantId), eq(studioJobItems.status, "in_progress"), gt(studioJobItems.leaseUntil, now)));
    if ((busy?.n ?? 0) >= STUDIO_TENANT_CONCURRENCY) return null;
    const [next] = await tx
      .select()
      .from(studioJobItems)
      .where(
        and(
          eq(studioJobItems.tenantId, s.tenantId),
          eq(studioJobItems.storeId, s.storeId),
          eq(studioJobItems.jobId, job.id),
          or(eq(studioJobItems.status, "queued"), and(eq(studioJobItems.status, "in_progress"), lt(studioJobItems.leaseUntil, now))),
        ),
      )
      .orderBy(asc(studioJobItems.position))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!next) return null;
    if (next.attempts >= MAX_ATTEMPTS) {
      // A crashed attempt used the last try.
      await tx.update(studioJobItems).set({ status: "failed", errorCategory: next.errorCategory ?? "abandoned", leaseUntil: null, updatedAt: now }).where(eq(studioJobItems.id, next.id));
      return { ...next, exhausted: true as const };
    }
    const [row] = await tx
      .update(studioJobItems)
      .set({ status: "in_progress", attempts: next.attempts + 1, leaseUntil: new Date(now.getTime() + LEASE_MS), updatedAt: now })
      .where(eq(studioJobItems.id, next.id))
      .returning();
    return { ...row!, exhausted: false as const };
  });
  if (!claimed) return viewOf(db, ctx, await settleJob(db, job, job.status === "needs_attention" ? job.attentionReason : null));
  if (claimed.exhausted) return viewOf(db, ctx, await settleJob(db, job));

  // Only while this call still holds the claim: after its lease another call may have finished the item.
  const release = (patch: Partial<typeof studioJobItems.$inferInsert>) =>
    db.update(studioJobItems).set({ leaseUntil: null, updatedAt: new Date(), ...patch }).where(and(eq(studioJobItems.tenantId, s.tenantId), eq(studioJobItems.id, claimed.id), eq(studioJobItems.status, "in_progress"), eq(studioJobItems.leaseUntil, claimed.leaseUntil!)));
  const isAi = job.provider !== "local";
  let attention: string | null = null;
  // Every provider call has its own ledger id. `attempts` restarts on "Try again", so it cannot be part of it.
  const usage = { ...s, userId: ctx.userId, requestId: `studio:${claimed.id}:${crypto.randomUUID()}`, featureKey: STUDIO_FEATURE_KEY, provider: job.provider, merchantKey: false };
  let ledger: "none" | "reserved" | "settled" = "none";
  try {
    const resolved = await providerForJob(db, ctx, job);
    const provider = resolved?.provider;
    usage.merchantKey = resolved?.merchantKey ?? false;
    const direction = await directionFor(db, job, claimed.direction);
    if (!provider) {
      attention = "The AI key for images is no longer configured. Add it again, then press Try again.";
      await release({ status: "queued", attempts: claimed.attempts - 1 });
    } else if (!direction) {
      await release({ status: "failed", errorCategory: "permanent" });
    } else {
      const src = await readAssetBytes(db, s, job.sourceAssetId, 1600);
      if (isAi) {
        await assertStorageRoom(db, s); // do not pay for a picture that cannot be saved
        await reserveImageUse(db, usage, { now });
        ledger = "reserved";
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
      let result;
      try {
        result = await provider.generate({ source: { bytes: src.bytes, mime: "image/webp" }, direction, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
      if (isAi) {
        // Counted as soon as the provider answered: it was billed even if the picture cannot be used or saved.
        await recordImageUsage(db, { ...usage, model: result.model, ok: true, inputUnits: result.inputUnits, outputUnits: result.outputUnits });
        ledger = "settled";
      }
      // Whatever a provider returns is treated like an upload: sniffed, size-capped, re-encoded, metadata dropped.
      const image = await normaliseImage(result.image, { maxBytes: 30 * 1024 * 1024 }).catch(() => {
        throw new StudioProviderError("malformed");
      });
      const asset = await storeAsset(db, {
        ...s,
        kind: isAi ? "ai_generated" : "enhanced",
        image,
        sourceAssetId: job.sourceAssetId,
        provenance: { provider: provider.id, model: result.model, direction: direction.key, directionLabel: direction.label, jobId: job.id, producedAt: new Date().toISOString() },
        kept: false,
        createdBy: ctx.userId,
      });
      await release({ status: "completed", errorCategory: null, resultAssetId: asset.id });
    }
  } catch (e) {
    const failure = e instanceof StudioProviderError ? e.category : isDomainError(e) ? e.code : "internal";
    if (ledger === "reserved") await recordImageUsage(db, { ...usage, ...(e instanceof StudioProviderError && e.billed ? { ...e.billed, ok: true } : { model: null, ok: false, inputUnits: 0, outputUnits: 0 }), errorCategory: failure });
    // A limit found BEFORE any provider call: nothing was spent, the item simply waits.
    if (isDomainError(e) && e.code === "limit_reached" && ledger === "none") {
      attention = e.message;
      await release({ status: "queued", attempts: claimed.attempts - 1 });
    } else {
      const retry = e instanceof StudioProviderError && e.retryable && claimed.attempts < MAX_ATTEMPTS;
      await release({ status: retry ? "queued" : "failed", errorCategory: failure });
      if (!(e instanceof StudioProviderError) && !isDomainError(e)) {
        const { logger } = await import("@/server/logging");
        logger.error("studio item failed", { jobId: job.id, itemId: claimed.id, error: e });
      }
    }
  }
  job = await settleJob(db, job, attention);
  return viewOf(db, ctx, job);
}

/** Runs the job until nothing is left to do in this call (bounded by the item count). Used by tests and small local jobs. */
export async function runStudioJob(db: Db, ctx: TenantContext, storeId: string, jobId: string): Promise<StudioJobView> {
  let view = await getStudioJob(db, ctx, storeId, jobId);
  for (let i = 0; i < view.counts.total * MAX_ATTEMPTS + 1 && view.hasWork; i++) view = await runNextStudioItem(db, ctx, storeId, jobId);
  return view;
}

/** Puts failed items back in the queue (and clears "needs attention") so the merchant can try again. */
export async function retryStudioJob(db: Db, ctx: TenantContext, storeId: string, jobId: string): Promise<StudioJobView> {
  authorize(ctx, "creative.use");
  const store = await getStore(db, ctx, storeId);
  const s = { tenantId: ctx.tenantId, storeId: store.id };
  const job = await loadJob(db, s, jobId);
  if (!["failed", "partially_completed", "needs_attention"].includes(job.status)) return viewOf(db, ctx, job);
  await db
    .update(studioJobItems)
    .set({ status: "queued", attempts: 0, errorCategory: null, leaseUntil: null, updatedAt: new Date() })
    .where(and(eq(studioJobItems.tenantId, s.tenantId), eq(studioJobItems.storeId, s.storeId), eq(studioJobItems.jobId, job.id), inArray(studioJobItems.status, ["failed"])));
  await db.update(studioJobs).set({ attentionReason: null }).where(and(eq(studioJobs.tenantId, s.tenantId), eq(studioJobs.id, job.id)));
  return viewOf(db, ctx, await settleJob(db, { ...job, attentionReason: null }));
}
