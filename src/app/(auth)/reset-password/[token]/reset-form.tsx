"use client";

import { useActionState } from "react";
import { resetPasswordAction } from "@/server/actions/recovery";
import { Alert, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <Field label="New password" name="password" error={fe.password} hint="At least 10 characters. You will be signed out everywhere.">
        <Input name="password" type="password" autoComplete="new-password" invalid={!!fe.password} required minLength={10} />
      </Field>
      <Field label="Repeat new password" name="confirm" error={fe.confirm}>
        <Input name="confirm" type="password" autoComplete="new-password" invalid={!!fe.confirm} required minLength={10} />
      </Field>
      <SubmitButton pendingLabel="Saving…" className="mt-2 w-full">
        Save new password
      </SubmitButton>
    </form>
  );
}
