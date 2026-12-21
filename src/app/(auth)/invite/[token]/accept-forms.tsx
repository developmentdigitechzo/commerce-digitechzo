"use client";

import { useActionState } from "react";
import { acceptInviteNewAction, acceptInviteSignedInAction, acceptInviteSignInAction } from "@/server/actions/recovery";
import { Alert, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function AcceptNewForm({ token }: { token: string }) {
  const [state, action] = useActionState(acceptInviteNewAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <Field label="Your name" name="name" error={fe.name}>
        <Input name="name" autoComplete="name" defaultValue={state.values?.name} invalid={!!fe.name} required maxLength={120} />
      </Field>
      <Field label="Password" name="password" error={fe.password} hint="At least 10 characters.">
        <Input name="password" type="password" autoComplete="new-password" invalid={!!fe.password} required minLength={10} />
      </Field>
      <SubmitButton pendingLabel="Joining…" className="w-full">
        Create account and join
      </SubmitButton>
    </form>
  );
}

export function AcceptSignInForm({ token }: { token: string }) {
  const [state, action] = useActionState(acceptInviteSignInAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <Field label="Password" name="password" error={fe.password}>
        <Input name="password" type="password" autoComplete="current-password" invalid={!!fe.password} required />
      </Field>
      <SubmitButton pendingLabel="Joining…" className="w-full">
        Sign in and join
      </SubmitButton>
    </form>
  );
}

export function AcceptSignedInForm({ token, organizationName }: { token: string; organizationName: string }) {
  const [state, action] = useActionState(acceptInviteSignedInAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <SubmitButton pendingLabel="Joining…" className="w-full">
        {`Join ${organizationName}`}
      </SubmitButton>
    </form>
  );
}
