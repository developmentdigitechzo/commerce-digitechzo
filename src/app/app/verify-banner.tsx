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
    <div role="region" aria-label="Email not confirmed" data-testid="verify-banner" className="border-b border-warning-700/30 bg-warning-50 px-4 py-1.5 text-[0.8125rem] leading-5 text-warning-700 sm:px-6">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <p>
          <strong title={email}>Email not confirmed.</strong>{" "}
          {delivery === "not_configured" ? "Email sending is not connected yet, so no link can be delivered. You can still use everything, and share team invitation links yourself." : "Needed only to invite teammates."}
          {delivery === "fake" && " Test mode: emails are saved, not delivered."}
        </p>
        {delivery !== "not_configured" && <form action={action} className="shrink-0">
          <SubmitButton variant="secondary" size="sm" pendingLabel="Queuing…">
            <span className="sm:hidden">Send again</span>
            <span className="hidden sm:inline">Send confirmation link again</span>
          </SubmitButton>
        </form>}
      </div>
      {state.message && (
        <p role="status" className={`mt-1 ${state.ok ? "" : "font-medium text-danger-700"}`}>
          {state.message}
        </p>
      )}
    </div>
  );
}
