"use client";

import { useActionState } from "react";
import { resendVerificationAction } from "@/server/actions/recovery";
import { SubmitButton } from "@/components/submit-button";

/**
 * Truthful "unverified" banner. Unverified accounts can keep working; only inviting teammates needs a confirmed address.
 * It says plainly when this server cannot deliver email at all.
 */
export function VerifyBanner({ email, delivery }: { email: string; delivery: "fake" | "not_configured" }) {
  const [state, action] = useActionState(resendVerificationAction, { ok: false });
  return (
    <div role="region" aria-label="Email not confirmed" data-testid="verify-banner" className="border-b border-warning-700/30 bg-warning-50 px-4 py-2.5 text-sm text-warning-700 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p>
          <strong>Email not confirmed.</strong> {email} is not confirmed yet. You can keep working; inviting teammates needs a confirmed address.
          {delivery === "not_configured" && " Email sending is not connected on this server yet, so no message can be delivered."}
          {delivery === "fake" && " Test mode: emails are saved to a developer inbox and not delivered."}
        </p>
        <form action={action} className="shrink-0">
          <SubmitButton variant="secondary" size="sm" pendingLabel="Queuing…">
            Send confirmation link again
          </SubmitButton>
        </form>
      </div>
      {state.message && (
        <p role="status" className={`mt-1 ${state.ok ? "" : "font-medium text-danger-700"}`}>
          {state.message}
        </p>
      )}
    </div>
  );
}
