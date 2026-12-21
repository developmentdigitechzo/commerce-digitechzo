"use client";

import { useActionState } from "react";
import { connectWooStoreAction, type WooConnectState } from "@/server/actions/woocommerce";
import { Alert, ButtonLink, Disclosure, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { WooWebhookPanel } from "@/components/woo-webhook-panel";

export function WooConnectForm({ baseUrl }: { baseUrl?: string }) {
  const [state, action] = useActionState<WooConnectState, FormData>(connectWooStoreAction, { ok: false });

  if (state.ok && state.storeId && state.webhookSecret && state.siteId) {
    return (
      <div className="flex flex-col gap-5" data-testid="woo-connect-result">
        {state.testOk ? (
          <Alert tone="success" title="Connection test passed">
            Your WooCommerce store answered with your keys. You can start the import from the connection page.
          </Alert>
        ) : (
          <Alert tone="warning" title="Store saved, but not connected yet">
            {state.testMessage ?? "The connection test did not pass."} Fix the problem, then run Test connection on the connection page.
          </Alert>
        )}
        <WooWebhookPanel siteId={state.siteId} baseUrl={baseUrl} secret={state.webhookSecret} />
        <div className="flex justify-end">
          <ButtonLink href={`/app/stores/${state.storeId}/integration`} data-testid="go-to-connection">
            I saved the secret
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
      <Field label="Store address" name="siteUrl" error={fe.siteUrl} hint="The https address of your WordPress site, e.g. https://shop.example.com">
        <Input name="siteUrl" type="url" inputMode="url" defaultValue={v.siteUrl} invalid={!!fe.siteUrl} required placeholder="https://shop.example.com" />
      </Field>
      <Field label="Consumer key" name="consumerKey" error={fe.consumerKey} hint="Starts with ck_">
        <Input name="consumerKey" type="password" autoComplete="off" spellCheck={false} invalid={!!fe.consumerKey} required placeholder="ck_…" />
      </Field>
      <Field label="Consumer secret" name="consumerSecret" error={fe.consumerSecret} hint="Starts with cs_. Stored encrypted and never shown again.">
        <Input name="consumerSecret" type="password" autoComplete="off" spellCheck={false} invalid={!!fe.consumerSecret} required placeholder="cs_…" />
      </Field>
      <Disclosure summary="Where do I find these keys?">
        <ol className="list-decimal space-y-1 pl-5">
          <li>In WordPress, open WooCommerce, Settings, Advanced, REST API.</li>
          <li>Choose Add key, give it a description, pick your user and set Permissions to Read.</li>
          <li>Choose Generate API key and copy the Consumer key and Consumer secret here.</li>
        </ol>
      </Disclosure>
      <Disclosure summary="What this connection can do">
        <ul className="list-disc space-y-1 pl-5">
          <li>Reads products, categories and orders from the last 30 days. It never changes anything in your store.</li>
          <li>Imported items are shown read-only with the label “From WooCommerce”; edit them in WooCommerce.</li>
          <li>We store no customer names, emails or addresses from your orders.</li>
          <li>You can replace the keys or disconnect at any time.</li>
        </ul>
      </Disclosure>
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Saving and testing…">Save and test connection</SubmitButton>
      </div>
    </form>
  );
}
