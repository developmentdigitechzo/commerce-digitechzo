"use client";

import { useActionState, useState } from "react";
import { disconnectAction, reconnectAction, rotateKeyAction, type CredentialsState } from "@/server/actions/stores";
import { Alert, Button, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CredentialsPanel } from "@/components/credentials-panel";
import type { IntegrationStatus } from "@/server/db/schema";

type Stamped<T> = T & { at?: number };

/** Stamps each result so the UI can tell which action finished most recently. */
function stamped<T extends object>(action: (prev: T, fd: FormData) => Promise<T>) {
  return async (prev: Stamped<T>, fd: FormData): Promise<Stamped<T>> => ({ ...(await action(prev, fd)), at: Date.now() });
}

const rotateStamped = stamped<CredentialsState>(rotateKeyAction);
const reconnectStamped = stamped<CredentialsState>(reconnectAction);
const disconnectStamped = stamped(disconnectAction);

export function IntegrationActions({ storeId, status, baseUrl }: { storeId: string; status: IntegrationStatus; baseUrl?: string }) {
  const [rotateState, rotate] = useActionState<Stamped<CredentialsState>, FormData>(rotateStamped, { ok: false });
  const [reconnectState, reconnect] = useActionState<Stamped<CredentialsState>, FormData>(reconnectStamped, { ok: false });
  const [disconnectState, disconnect] = useActionState(disconnectStamped, { ok: false });
  const [confirming, setConfirming] = useState(false);

  // Only the most recent action's outcome is shown, so a revoked key is never presented as current.
  const latest = [rotateState, reconnectState, disconnectState]
    .filter((s) => s.at)
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
  const issued =
    latest && latest !== disconnectState && latest.ok && status !== "disconnected"
      ? (latest as Stamped<CredentialsState>)
      : null;

  return (
    <div className="flex flex-col gap-4">
      {issued?.secret && (
        <>
          {issued.message && <Alert tone="success">{issued.message}</Alert>}
          <CredentialsPanel secret={issued.secret} baseUrl={baseUrl} />
        </>
      )}
      {latest && !latest.ok && latest.message && latest !== disconnectState && <Alert>{latest.message}</Alert>}
      {latest === disconnectState && disconnectState.message && (
        <Alert tone={disconnectState.ok ? "success" : "danger"}>{disconnectState.message}</Alert>
      )}

      <div className="flex flex-wrap gap-2">
        {status === "disconnected" ? (
          <form action={reconnect} onSubmit={() => setConfirming(false)}>
            <input type="hidden" name="storeId" value={storeId} />
            <SubmitButton pendingLabel="Reconnecting…">Reconnect</SubmitButton>
          </form>
        ) : (
          <>
            {/* A new key closes the dialog (the key changes the element), so the one-time secret behind it is visible. */}
            <ConfirmDialog
              key={rotateState.at ?? 0}
              triggerLabel="Rotate server key"
              triggerVariant="secondary"
              title="Replace the server key?"
              description="The key your website uses now stops working at once, and its events are refused until you paste the new key."
            >
              <form action={rotate}>
                <input type="hidden" name="storeId" value={storeId} />
                <SubmitButton variant="danger" pendingLabel="Issuing key…" className="w-full">
                  Replace key
                </SubmitButton>
              </form>
            </ConfirmDialog>
            {!confirming && (
              <Button type="button" variant="danger" onClick={() => setConfirming(true)}>
                Disconnect
              </Button>
            )}
          </>
        )}
      </div>

      {confirming && status !== "disconnected" && (
        <form action={disconnect} className="flex flex-col gap-3 rounded-md border border-danger-700/30 bg-danger-50 p-4">
          <input type="hidden" name="storeId" value={storeId} />
          <p className="text-sm text-danger-700">
            Revokes all server keys. New events are rejected and automations for this store stop. Events already received are kept.
          </p>
          <Field label="Type DISCONNECT to confirm" name="confirm" error={disconnectState.fieldErrors?.confirm}>
            <Input name="confirm" autoComplete="off" invalid={!!disconnectState.fieldErrors?.confirm} />
          </Field>
          <div className="flex gap-2">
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
