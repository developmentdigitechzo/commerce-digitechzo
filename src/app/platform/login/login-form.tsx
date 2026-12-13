"use client";

import { useActionState } from "react";
import { platformSignInAction } from "@/server/actions/platform";
import { Alert, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function PlatformLoginForm() {
  const [state, action] = useActionState(platformSignInAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <Field label="Email" name="email">
        <Input name="email" type="email" autoComplete="username" defaultValue={state.values?.email} required />
      </Field>
      <Field label="Password" name="password">
        <Input name="password" type="password" autoComplete="current-password" required />
      </Field>
      <SubmitButton pendingLabel="Signing in…" className="mt-2 w-full">
        Sign in
      </SubmitButton>
    </form>
  );
}
