"use client";

import { useActionState } from "react";
import { connectCustomStoreAction, type CredentialsState } from "@/server/actions/stores";
import { Alert, ButtonLink, Disclosure, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { CredentialsPanel } from "@/components/credentials-panel";

export function ConnectStoreForm({ baseUrl }: { baseUrl?: string }) {
  const [state, action] = useActionState<CredentialsState, FormData>(connectCustomStoreAction, { ok: false });

  if (state.ok && state.secret && state.storeId) {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="info" title="Store created. Not connected yet.">
          It becomes Connected after your server sends a valid event.
        </Alert>
        <CredentialsPanel secret={state.secret} siteId={state.siteId} baseUrl={baseUrl} />
        <div className="flex justify-end">
          <ButtonLink href={`/app/stores/${state.storeId}`} data-testid="go-to-store">
            I saved the key
          </ButtonLink>
        </div>
      </div>
    );
  }

  const v = state.values ?? {};
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <Field label="Store name" name="name" error={fe.name}>
        <Input name="name" defaultValue={v.name} invalid={!!fe.name} required maxLength={80} placeholder="Store name" />
      </Field>
      <Field label="Website address" name="websiteUrl" error={fe.websiteUrl} hint="Starts with https://">
        <Input
          name="websiteUrl"
          type="url"
          inputMode="url"
          defaultValue={v.websiteUrl}
          invalid={!!fe.websiteUrl}
          required
          placeholder="https://yourstore.com"
        />
      </Field>
      <Disclosure summary="What this connection can do">
        <ul className="list-disc space-y-1 pl-5">
          <li>Receives commerce events your server sends (orders, payments, carts).</li>
          <li>Reads nothing from your store and changes nothing on it.</li>
          <li>You can rotate the key or disconnect at any time.</li>
        </ul>
      </Disclosure>
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Creating connection…">Create connection</SubmitButton>
      </div>
    </form>
  );
}
