"use client";

import { useActionState } from "react";
import { signUpAction } from "@/server/actions/auth";
import { Alert, Field, Input } from "@/components/ui";
import type { StartPath } from "@/lib/start-path";
import { SubmitButton } from "@/components/submit-button";

export function SignUpForm({ path }: { path: StartPath | null }) {
  const [state, action] = useActionState(signUpAction, { ok: false });
  const v = state.values ?? {};
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {path && <input type="hidden" name="path" value={path} />}
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <Field label="Your name" name="name" error={fe.name}>
        <Input name="name" autoComplete="name" defaultValue={v.name} invalid={!!fe.name} required maxLength={120} />
      </Field>
      <Field label="Work email" name="email" error={fe.email}>
        <Input name="email" type="email" autoComplete="email" defaultValue={v.email} invalid={!!fe.email} required />
      </Field>
      <Field label="Business or organization name" name="organizationName" error={fe.organizationName}>
        <Input
          name="organizationName"
          autoComplete="organization"
          defaultValue={v.organizationName}
          invalid={!!fe.organizationName}
          required
          maxLength={120}
        />
      </Field>
      <Field label="Password" name="password" error={fe.password} hint="At least 10 characters.">
        <Input name="password" type="password" autoComplete="new-password" invalid={!!fe.password} required minLength={10} />
      </Field>
      <SubmitButton pendingLabel="Creating account…" className="mt-2 w-full">
        Create account
      </SubmitButton>
    </form>
  );
}
