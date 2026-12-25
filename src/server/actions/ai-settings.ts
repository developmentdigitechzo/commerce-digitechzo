"use server";

import { revalidatePath } from "next/cache";
import { AI_TEST_MESSAGES, type AiTestResult } from "@/lib/ai-provider-options";
import { testAiConnection } from "@/server/assistant/providers/resolve";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { deleteAiSettings, saveAiSettings } from "@/server/modules/ai-settings";
import { DomainError } from "@/server/modules/errors";
import { accountLimiters } from "@/server/security/account-limiters";
import { formValues, toFormState, type FormState } from "./result";

/** The API key is deliberately NOT echoed back in `values`: it is write-only. */
export async function saveAiSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["providerType", "model", "baseUrl"]);
  const apiKey = fd.get("apiKey");
  try {
    const { ctx } = await requireContext();
    await saveAiSettings(await getDb(), ctx, {
      providerType: values.providerType as "openai_compatible",
      model: values.model!,
      baseUrl: values.baseUrl,
      apiKey: typeof apiKey === "string" ? apiKey : "",
    });
    revalidatePath("/app/settings/ai");
    return { ok: true, message: "Saved. Press “Test connection” to check that the key and model work." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function deleteAiSettingsAction(_prev: FormState, _fd: FormData): Promise<FormState> {
  void _fd;
  try {
    const { ctx } = await requireContext();
    const removed = await deleteAiSettings(await getDb(), ctx);
    revalidatePath("/app/settings/ai");
    return { ok: true, message: removed ? "Your provider and key were deleted. The assistant now uses the default engine." : "There was nothing to delete." };
  } catch (e) {
    return toFormState(e);
  }
}

export interface TestState extends FormState {
  result?: AiTestResult;
}

export async function testAiConnectionAction(_prev: TestState, _fd: FormData): Promise<TestState> {
  void _fd;
  try {
    const { ctx } = await requireContext();
    if (!(await accountLimiters.connectionTest.takeAsync(`ai:${ctx.tenantId}`))) throw new DomainError("rate_limited", "You have tested the connection several times. Wait a minute, then try again.");
    const result = await testAiConnection(await getDb(), ctx);
    revalidatePath("/app/settings/ai");
    return { ok: result === "works", result, message: AI_TEST_MESSAGES[result] };
  } catch (e) {
    return toFormState(e);
  }
}
