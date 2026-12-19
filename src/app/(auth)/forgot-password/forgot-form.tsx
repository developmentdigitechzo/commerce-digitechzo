"use client";

import { useActionState } from "react";
import { forgotPasswordAction } from "@/server/actions/recovery";
import { Alert, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function ForgotPasswordForm() {
  const [state, action] = useActionState(forgotPasswordAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && (state.ok ? <Alert tone="success">{state.message}</Alert> : <Alert>{state.message}</Alert>)}
      <Field label="Email" name="email" error={fe.email}>
        <Input name="email" type="email" autoComplete="email" defaultValue={state.values?.email} invalid={!!fe.email} required />
      </Field>
      <SubmitButton pendingLabel="Sending…" className="mt-2 w-full">
        Send reset link
      </SubmitButton>
    </form>
  );
}
