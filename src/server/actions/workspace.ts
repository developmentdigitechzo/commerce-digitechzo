"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { switchWorkspace } from "@/server/modules/accounts";
import { isDomainError } from "@/server/modules/errors";

/** Opens another workspace the signed-in person belongs to. The id is only a request: membership is checked in the module. */
export async function switchWorkspaceAction(fd: FormData): Promise<void> {
  const session = await requireSession();
  try {
    await switchWorkspace(await getDb(), session, String(fd.get("tenantId") ?? ""));
  } catch (e) {
    if (!isDomainError(e)) throw e;
  }
  revalidatePath("/app", "layout");
  redirect("/app");
}
