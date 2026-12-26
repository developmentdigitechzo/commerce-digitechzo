"use client";

import { useActionState } from "react";
import { signInAction } from "@/server/actions/auth";
import { Alert, Field, Input } from "@/components/ui";
import type { StartPath } from "@/lib/start-path";
import { SubmitButton } from "@/components/submit-button";

export function LoginForm({ path, next }: { path: StartPath | null; next: string | null }) {
  const [state, action] = useActionState(signInAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {path && <input type="hidden" name="path" value={path} />}
      {next && <input type="hidden" name="next" value={next} />}
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <Field label="Email" name="email" error={fe.email}>
        <Input name="email" type="email" autoComplete="email" defaultValue={state.values?.email} invalid={!!fe.email} required />
      </Field>
      <Field label="Password" name="password" error={fe.password}>
        <Input name="password" type="password" autoComplete="current-password" invalid={!!fe.password} required />
      </Field>
      <SubmitButton pendingLabel="Signing in…" className="mt-2 w-full">
        Sign in
      </SubmitButton>
    </form>
  );
}
