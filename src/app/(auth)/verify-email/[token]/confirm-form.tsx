"use client";

import { useActionState } from "react";
import { confirmEmailAction } from "@/server/actions/recovery";
import { Alert, ButtonLink } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function ConfirmEmailForm({ token }: { token: string }) {
  const [state, action] = useActionState(confirmEmailAction, { ok: false });
  if (state.ok) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="success">{state.message}</Alert>
        <ButtonLink href="/app">Continue</ButtonLink>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      {state.message && <Alert>{state.message}</Alert>}
      <p className="text-sm text-graphite-700">Press the button to confirm this email address for your DigiTechzo Commerce account.</p>
      <SubmitButton pendingLabel="Confirming…" className="w-full">
        Confirm email address
      </SubmitButton>
    </form>
  );
}
