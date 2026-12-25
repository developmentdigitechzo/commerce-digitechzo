"use server";

/** Merchant review moderation. Thin: resolve the session context, call the module (it authorizes and scopes by tenant). */
import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { moderateReview } from "@/server/modules/reviews";
import { formValues, toFormState, type FormState } from "./result";

export async function moderateReviewAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "reviewId", "decision"]);
  try {
    const { ctx } = await requireContext();
    const decision = values.decision === "approved" ? "approved" : "hidden";
    await moderateReview(await getDb(), ctx, values.storeId!, values.reviewId!, decision);
    revalidatePath(`/app/stores/${values.storeId}/reviews`);
    return { ok: true, message: decision === "approved" ? "Review approved. It is now shown on the product page." : "Review hidden. It is not shown on the storefront." };
  } catch (e) {
    return toFormState(e, values);
  }
}
