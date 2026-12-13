"use client";

import { useActionState } from "react";
import { connectCustomStoreAction, type CredentialsState } from "@/server/actions/stores";
import { Alert, ButtonLink, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { CredentialsPanel } from "@/components/credentials-panel";

export function ConnectStoreForm() {
  const [state, action] = useActionState<CredentialsState, FormData>(connectCustomStoreAction, { ok: false });

  if (state.ok && state.secret && state.storeId) {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="success" title="Store created — connection not verified yet">
          Install the key on your server and send a test event. The store becomes Connected only after a valid event arrives.
        </Alert>
        <CredentialsPanel secret={state.secret} siteId={state.siteId} />
        <div className="flex justify-end">
          <ButtonLink href={`/app/stores/${state.storeId}`} data-testid="go-to-store">
            I saved the key — continue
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
        <Input name="name" defaultValue={v.name} invalid={!!fe.name} required maxLength={80} placeholder="e.g. Aurora Goods" />
      </Field>
      <Field label="Website address" name="websiteUrl" error={fe.websiteUrl} hint="The public address of your store, starting with https://">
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
      <div className="rounded-lg bg-graphite-50 p-4 text-sm text-graphite-700">
        <div className="font-medium text-graphite-900">What DigiTechzo will be able to do</div>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Receive commerce events your server sends (orders, payments, carts).</li>
          <li>Read nothing from your store and change nothing on it.</li>
          <li>You can rotate or revoke the key and disconnect at any time.</li>
        </ul>
      </div>
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Creating connection…">Create connection</SubmitButton>
      </div>
    </form>
  );
}
