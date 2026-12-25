"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { moderateReviewAction } from "@/server/actions/reviews";
import type { FormState } from "@/server/actions/result";

const initial: FormState = { ok: false };

/** One decision button for one review. The server decides; the list then re-reads the saved status. */
export function ModerateForm({ storeId, reviewId, decision }: { storeId: string; reviewId: string; decision: "approved" | "hidden" }) {
  const [state, action] = useActionState(moderateReviewAction, initial);
  return (
    <form action={action} data-testid={`review-${decision}`}>
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="reviewId" value={reviewId} />
      <input type="hidden" name="decision" value={decision} />
      <SubmitButton variant={decision === "approved" ? "primary" : "secondary"} size="sm" pendingLabel="Saving…" className="min-h-11 md:min-h-9">
        {decision === "approved" ? "Approve" : "Hide"}
      </SubmitButton>
      {state.message && !state.ok && <p role="alert" className="mt-1 text-sm text-danger-700">{state.message}</p>}
    </form>
  );
}
