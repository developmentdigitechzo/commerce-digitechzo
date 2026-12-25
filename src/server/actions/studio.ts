"use server";

/**
 * Server actions of the media library, Product Studio and AI features. Thin: resolve the signed-in
 * context, call a module (which authorizes and scopes by tenant), map errors to safe messages.
 */
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { logger } from "@/server/logging";
import { isLookupSlug } from "@/lib/storefront-routing";
import { setAiFeature } from "@/server/modules/ai-features";
import { isDomainError } from "@/server/modules/errors";
import { attachProductImages, changeProductImage, publicImagesForVariants, type ProductImageChange, type PublicImage } from "@/server/modules/media";
import { draftProductCopy, type CopyDraft, type CopyFacts, type SizeGuideInput } from "@/server/modules/product-copy";
import { completeStudioDraft, discardStudioDraft, saveSizeGuide, saveStudioDraft } from "@/server/modules/product-studio";
import { getPublicStoreBySlug } from "@/server/modules/stores";
import { retryStudioJob, runNextStudioItem, startStudioJob, type StartStudioInput, type StudioJobView } from "@/server/modules/studio";
import { newTraceId } from "@/server/security/crypto";
import { checkoutLimiters } from "@/server/security/public-limiters";
import { clientIp } from "@/server/security/rate-limit";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; message: string; fieldErrors?: Record<string, string> };

function fail(e: unknown): ActionResult<never> {
  if (isDomainError(e)) return { ok: false, message: e.message, fieldErrors: e.fieldErrors };
  if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_")) throw e;
  const referenceId = newTraceId();
  logger.error("studio action failed", { referenceId, error: e });
  return { ok: false, message: `Something failed on our side. Refresh to see the current state; if it keeps happening, contact support with reference ${referenceId}.` };
}

async function run<T>(fn: (db: Awaited<ReturnType<typeof getDb>>, ctx: Awaited<ReturnType<typeof requireContext>>["ctx"]) => Promise<T>): Promise<ActionResult<T>> {
  try {
    const { ctx } = await requireContext();
    return { ok: true, data: await fn(await getDb(), ctx) };
  } catch (e) {
    return fail(e);
  }
}

export async function saveStudioDraftAction(storeId: string, draftId: string, data: unknown): Promise<ActionResult<{ savedAt: string }>> {
  return run(async (db, ctx) => ({ savedAt: (await saveStudioDraft(db, ctx, storeId, draftId, data)).updatedAt.toISOString() }));
}

export async function startStudioJobAction(storeId: string, input: StartStudioInput): Promise<ActionResult<StudioJobView>> {
  return run((db, ctx) => startStudioJob(db, ctx, storeId, input));
}

/** Processes at most one image, then returns the job as it is now. The browser calls it until `hasWork` is false. */
export async function runStudioJobAction(storeId: string, jobId: string): Promise<ActionResult<StudioJobView>> {
  return run((db, ctx) => runNextStudioItem(db, ctx, storeId, jobId));
}

export async function retryStudioJobAction(storeId: string, jobId: string): Promise<ActionResult<StudioJobView>> {
  return run((db, ctx) => retryStudioJob(db, ctx, storeId, jobId));
}

export async function draftCopyAction(storeId: string, facts: CopyFacts, mode: "template" | "ai"): Promise<ActionResult<CopyDraft>> {
  return run((db, ctx) => draftProductCopy(db, ctx, storeId, facts, mode));
}

/** Saves the latest draft state, then creates the product. */
export async function completeStudioDraftAction(storeId: string, draftId: string, data: unknown): Promise<ActionResult<{ productId: string }>> {
  return run(async (db, ctx) => {
    await saveStudioDraft(db, ctx, storeId, draftId, data);
    const done = await completeStudioDraft(db, ctx, storeId, draftId);
    revalidatePath(`/app/stores/${storeId}`, "layout");
    return done;
  });
}

export async function discardStudioDraftAction(storeId: string, draftId: string): Promise<ActionResult<null>> {
  return run(async (db, ctx) => {
    await discardStudioDraft(db, ctx, storeId, draftId);
    revalidatePath(`/app/stores/${storeId}/products`);
    return null;
  });
}

export async function attachProductImageAction(storeId: string, productId: string, assetId: string): Promise<ActionResult<null>> {
  return run(async (db, ctx) => {
    await attachProductImages(db, ctx, storeId, productId, [{ assetId }]);
    revalidatePath(`/app/stores/${storeId}`, "layout");
    return null;
  });
}

export async function changeProductImageAction(storeId: string, productId: string, imageId: string, change: ProductImageChange): Promise<ActionResult<null>> {
  return run(async (db, ctx) => {
    await changeProductImage(db, ctx, storeId, productId, imageId, change);
    revalidatePath(`/app/stores/${storeId}`, "layout");
    return null;
  });
}

export async function saveSizeGuideAction(storeId: string, productId: string, input: SizeGuideInput | null): Promise<ActionResult<{ missing: string[] }>> {
  return run(async (db, ctx) => {
    const out = await saveSizeGuide(db, ctx, storeId, productId, input);
    revalidatePath(`/app/stores/${storeId}`, "layout");
    return out;
  });
}

export async function setAiFeatureAction(storeId: string, featureKey: string, enabled: boolean, dailyCap: number): Promise<ActionResult<null>> {
  return run(async (db, ctx) => {
    await setAiFeature(db, ctx, storeId, featureKey, { enabled, dailyCap });
    revalidatePath(`/app/stores/${storeId}`, "layout");
    return null;
  });
}

/**
 * PUBLIC (no session): main product image for each cart line. The store is resolved from its slug on the
 * server; only images of active products are returned; unknown ids are ignored. Rate limited per address.
 */
export async function cartImagesAction(slug: string, variantIds: string[]): Promise<Record<string, PublicImage>> {
  try {
    if (typeof slug !== "string" || !isLookupSlug(slug) || !Array.isArray(variantIds) || variantIds.length > 50) return {};
    if (!(await checkoutLimiters.quote.takeAsync(`img:${clientIp(await headers())}`))) return {};
    const db = await getDb();
    const store = await getPublicStoreBySlug(db, slug);
    if (!store || store.status !== "active") return {};
    return await publicImagesForVariants(db, store, variantIds.filter((v): v is string => typeof v === "string"));
  } catch {
    return {}; // images are decoration: the cart still works with the placeholder
  }
}
