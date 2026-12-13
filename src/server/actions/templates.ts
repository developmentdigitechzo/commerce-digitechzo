"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { applyTemplate, rollbackToVersion } from "@/server/modules/store-config";
import { formValues, toFormState, type FormState } from "./result";

/** Thin: resolve context, call the module (which authorizes, tenant-scopes and checks the preview is current). */
export async function applyTemplateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "templateId", "mode", "expectedVersion"]);
  let version: number;
  try {
    const { ctx } = await requireContext();
    const r = await applyTemplate(await getDb(), ctx, values.storeId!, {
      templateId: values.templateId!,
      mode: values.mode === "override" ? "override" : "additive",
      expectedVersion: Number.parseInt(values.expectedVersion!, 10),
    });
    version = r.version;
  } catch (e) {
    return toFormState(e, values);
  }
  revalidatePath(`/app/stores/${values.storeId}/template`);
  redirect(`/app/stores/${values.storeId}/template?done=applied&v=${version}`);
}

export async function rollbackTemplateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "version", "expectedVersion"]);
  let version: number;
  try {
    const { ctx } = await requireContext();
    const r = await rollbackToVersion(await getDb(), ctx, values.storeId!, {
      version: Number.parseInt(values.version!, 10),
      expectedVersion: Number.parseInt(values.expectedVersion!, 10),
    });
    version = r.version;
  } catch (e) {
    return toFormState(e, values);
  }
  revalidatePath(`/app/stores/${values.storeId}/template`);
  redirect(`/app/stores/${values.storeId}/template?done=rolledback&v=${version}`);
}
