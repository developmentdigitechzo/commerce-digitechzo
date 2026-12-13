"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { revertBrandVersion, upsertBrandProfile } from "@/server/modules/brand-profile";
import { toFormState, type FormState } from "./result";

export interface BrandFormState extends FormState {
  /** Version now saved, so the form can reset its "unsaved" baseline. */
  version?: number;
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const list = (fd: FormData, k: string) => fd.getAll(k).filter((v): v is string => typeof v === "string");

/** Thin: resolve context, call the module (which authorizes, validates and tenant-scopes), map errors to form state. */
export async function saveBrandAction(_prev: BrandFormState, fd: FormData): Promise<BrandFormState> {
  const storeId = str(fd, "storeId");
  try {
    const { ctx } = await requireContext();
    const expected = Number.parseInt(str(fd, "expectedVersion"), 10);
    const r = await upsertBrandProfile(await getDb(), ctx, storeId, {
      brandName: str(fd, "brandName"),
      description: str(fd, "description"),
      industry: str(fd, "industry"),
      voice: str(fd, "voice") as never,
      toneNote: str(fd, "toneNote"),
      targetAudience: str(fd, "targetAudience"),
      contentLanguage: str(fd, "contentLanguage"),
      marketingObjectives: str(fd, "marketingObjectives"),
      brandColours: list(fd, "brandColours"),
      visualStyle: str(fd, "visualStyle"),
      promotionalPreferences: str(fd, "promotionalPreferences"),
      approvedClaims: list(fd, "approvedClaims"),
      prohibitedClaims: list(fd, "prohibitedClaims"),
      regulatedCategory: fd.get("regulatedCategory") === "on",
      logoNote: str(fd, "logoNote"),
      expectedVersion: Number.isFinite(expected) ? expected : undefined,
    });
    revalidatePath(`/app/stores/${storeId}/brand`);
    return { ok: true, version: r.version, message: r.changed ? `Saved as version ${r.version}.` : "Nothing had changed, so no new version was created." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function revertBrandAction(_prev: BrandFormState, fd: FormData): Promise<BrandFormState> {
  const storeId = str(fd, "storeId");
  try {
    const { ctx } = await requireContext();
    const expected = Number.parseInt(str(fd, "expectedVersion"), 10);
    const r = await revertBrandVersion(await getDb(), ctx, storeId, Number.parseInt(str(fd, "version"), 10), {
      expectedVersion: Number.isFinite(expected) ? expected : undefined,
    });
    revalidatePath(`/app/stores/${storeId}/brand`);
    return { ok: true, version: r.version, message: `Restored. Saved as new version ${r.version}.` };
  } catch (e) {
    return toFormState(e);
  }
}
