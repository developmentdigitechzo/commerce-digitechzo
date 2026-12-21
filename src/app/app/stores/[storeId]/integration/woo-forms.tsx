"use client";

import { useActionState, useState } from "react";
import {
  continueWooImportAction,
  deleteWooCredentialsAction,
  disconnectWooAction,
  rotateWebhookSecretAction,
  saveWooCredentialsAction,
  startWooImportAction,
  testWooConnectionAction,
  type WooSecretState,
} from "@/server/actions/woocommerce";
import { Alert, Button, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { WooWebhookPanel } from "@/components/woo-webhook-panel";

type State = { ok: boolean; message?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> };
const initial: State = { ok: false };

function Result({ state, testId }: { state: State; testId?: string }) {
  if (!state.message) return null;
  return (
    <div data-testid={testId}>
      <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>
    </div>
  );
}

export function TestConnectionForm({ storeId }: { storeId: string }) {
  const [state, action] = useActionState<State, FormData>(testWooConnectionAction, initial);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="storeId" value={storeId} />
      <Result state={state} testId="test-result" />
      <div>
        <SubmitButton pendingLabel="Testing…">Test connection</SubmitButton>
      </div>
    </form>
  );
}

export function CredentialsForm({
  storeId,
  siteUrl,
  reconnect,
  siteId,
  baseUrl,
}: {
  storeId: string;
  siteUrl: string;
  reconnect: boolean;
  siteId: string;
  baseUrl?: string;
}) {
  const [state, action] = useActionState<WooSecretState, FormData>(saveWooCredentialsAction, initial);
  const fe = state.fieldErrors ?? {};
  return (
    <div className="flex flex-col gap-4">
      <Result state={state} testId="credentials-result" />
      {state.ok && state.webhookSecret && <WooWebhookPanel siteId={siteId} baseUrl={baseUrl} secret={state.webhookSecret} />}
      <form action={action} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="storeId" value={storeId} />
        <Field label="Store address" name="siteUrl" error={fe.siteUrl} hint="Change only if your store moved.">
          <Input name="siteUrl" type="url" inputMode="url" defaultValue={state.values?.siteUrl ?? siteUrl} invalid={!!fe.siteUrl} />
        </Field>
        <Field label="Consumer key" name="consumerKey" error={fe.consumerKey} hint="Starts with ck_">
          <Input name="consumerKey" type="password" autoComplete="off" spellCheck={false} invalid={!!fe.consumerKey} placeholder="ck_…" />
        </Field>
        <Field label="Consumer secret" name="consumerSecret" error={fe.consumerSecret} hint="Starts with cs_. Stored encrypted; never shown again.">
          <Input name="consumerSecret" type="password" autoComplete="off" spellCheck={false} invalid={!!fe.consumerSecret} placeholder="cs_…" />
        </Field>
        <div>
          <SubmitButton variant={reconnect ? "primary" : "secondary"} pendingLabel="Saving…">
            {reconnect ? "Save keys and reconnect" : "Replace keys"}
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}

export function RemoveKeysForm({ storeId }: { storeId: string }) {
  const [state, action] = useActionState<State, FormData>(deleteWooCredentialsAction, initial);
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <Result state={state} />
      {!confirming ? (
        <div>
          <Button type="button" variant="danger" onClick={() => setConfirming(true)}>
            Remove saved keys
          </Button>
        </div>
      ) : (
        <form action={action} className="flex flex-col gap-3 rounded-md border border-danger-700/30 bg-danger-50 p-4">
          <input type="hidden" name="storeId" value={storeId} />
          <input type="hidden" name="confirm" value="yes" />
          <p className="text-sm text-danger-700">The keys are deleted from our database. Imports stop until you save new keys. Webhooks keep working.</p>
          <div className="flex flex-wrap gap-2">
            <SubmitButton variant="danger" pendingLabel="Removing…">
              Remove keys
            </SubmitButton>
            <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function RotateWebhookSecretForm({ storeId, siteId, baseUrl, issued }: { storeId: string; siteId: string; baseUrl?: string; issued: boolean }) {
  const [state, action] = useActionState<WooSecretState, FormData>(rotateWebhookSecretAction, initial);
  return (
    <div className="flex flex-col gap-4">
      {state.ok && state.webhookSecret ? (
        <>
          <Alert tone="success">{state.message}</Alert>
          <WooWebhookPanel siteId={siteId} baseUrl={baseUrl} secret={state.webhookSecret} />
        </>
      ) : (
        <>
          <Result state={state} />
          <WooWebhookPanel siteId={siteId} baseUrl={baseUrl} />
        </>
      )}
      <form action={action}>
        <input type="hidden" name="storeId" value={storeId} />
        <SubmitButton variant="secondary" pendingLabel="Issuing…">
          {issued ? "Issue a new webhook secret" : "Issue webhook secret"}
        </SubmitButton>
      </form>
    </div>
  );
}

export function ImportControls({ storeId, canStart, canContinue }: { storeId: string; canStart: boolean; canContinue: boolean }) {
  const [startState, start] = useActionState<State, FormData>(startWooImportAction, initial);
  const [contState, cont] = useActionState<State, FormData>(continueWooImportAction, initial);
  const latest = contState.message ? contState : startState;
  return (
    <div className="flex flex-col gap-3">
      <Result state={latest} testId="import-result" />
      <div className="flex flex-wrap gap-2">
        {canStart && (
          <form action={start}>
            <input type="hidden" name="storeId" value={storeId} />
            <SubmitButton pendingLabel="Importing…">Start import</SubmitButton>
          </form>
        )}
        {canContinue && (
          <form action={cont}>
            <input type="hidden" name="storeId" value={storeId} />
            <SubmitButton variant="secondary" pendingLabel="Importing…">
              Continue import
            </SubmitButton>
          </form>
        )}
      </div>
    </div>
  );
}

export function DisconnectForm({ storeId }: { storeId: string }) {
  const [state, action] = useActionState<State, FormData>(disconnectWooAction, initial);
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <Result state={state} testId="disconnect-result" />
      {!confirming ? (
        <div>
          <Button type="button" variant="danger" onClick={() => setConfirming(true)}>
            Disconnect
          </Button>
        </div>
      ) : (
        <form action={action} className="flex flex-col gap-3 rounded-md border border-danger-700/30 bg-danger-50 p-4">
          <input type="hidden" name="storeId" value={storeId} />
          <p className="text-sm text-danger-700">
            Deletes the saved WooCommerce keys and webhook secret, stops any import and refuses webhooks. Products and orders already imported stay
            visible here, read-only. Nothing is changed in your WooCommerce store; remove the keys and webhooks there too.
          </p>
          <Field label="Type DISCONNECT to confirm" name="confirm" error={state.fieldErrors?.confirm}>
            <Input name="confirm" autoComplete="off" invalid={!!state.fieldErrors?.confirm} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <SubmitButton variant="danger" pendingLabel="Disconnecting…">
              Disconnect store
            </SubmitButton>
            <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
