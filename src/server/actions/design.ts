"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { composeHomeDraft, publishHome, rollbackHome, saveHomeDraft } from "@/server/modules/home-design";
import { DomainError } from "@/server/modules/errors";
import { formValues, toFormState, type FormState } from "./result";

const MAX_CONFIG_BYTES = 60_000;

/** Thin: resolve context, call the module (which authorizes, validates and audits), map errors to form state. */
export async function createDraftAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "packId"]);
  try {
    const { ctx } = await requireContext();
    await composeHomeDraft(await getDb(), ctx, values.storeId!, values.packId!);
    revalidatePath(`/app/stores/${values.storeId}/design`);
    return { ok: true, message: "Draft created from your products. Nothing is public yet.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function saveDraftAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "config"]);
  try {
    const { ctx } = await requireContext();
    const text = values.config ?? "";
    if (text.length > MAX_CONFIG_BYTES) throw new DomainError("validation", "That design is too large to save.");
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new DomainError("validation", "The design could not be read. Refresh the page and try again.");
    }
    await saveHomeDraft(await getDb(), ctx, values.storeId!, raw);
    revalidatePath(`/app/stores/${values.storeId}/design`);
    return { ok: true, message: "Draft saved. Shoppers do not see it until you publish.", values: { storeId: values.storeId! } };
  } catch (e) {
    return toFormState(e, { storeId: values.storeId ?? "" });
  }
}

export async function publishAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId"]);
  try {
    const { ctx } = await requireContext();
    const r = await publishHome(await getDb(), ctx, values.storeId!);
    revalidatePath(`/app/stores/${values.storeId}/design`);
    return { ok: true, message: `Published as version ${r.version}. Shoppers now see this homepage.`, values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function rollbackAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "version"]);
  try {
    const { ctx } = await requireContext();
    const r = await rollbackHome(await getDb(), ctx, values.storeId!, Number.parseInt(values.version ?? "", 10));
    revalidatePath(`/app/stores/${values.storeId}/design`);
    return { ok: true, message: `Version ${values.version} was restored and is live as version ${r.version}. Your draft now matches it.`, values };
  } catch (e) {
    return toFormState(e, values);
  }
}
