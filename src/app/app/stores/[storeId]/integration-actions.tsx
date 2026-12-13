"use client";

import { useActionState, useState } from "react";
import { disconnectAction, reconnectAction, rotateKeyAction, type CredentialsState } from "@/server/actions/stores";
import { Alert, Button, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { CredentialsPanel } from "@/components/credentials-panel";
import type { IntegrationStatus } from "@/server/db/schema";

export function IntegrationActions({ storeId, status }: { storeId: string; status: IntegrationStatus }) {
  const [rotateState, rotate] = useActionState<CredentialsState, FormData>(rotateKeyAction, { ok: false });
  const [reconnectState, reconnect] = useActionState<CredentialsState, FormData>(reconnectAction, { ok: false });
  const [disconnectState, disconnect] = useActionState(disconnectAction, { ok: false });
  const [confirming, setConfirming] = useState(false);
  const issued = rotateState.ok ? rotateState : reconnectState.ok ? reconnectState : null;

  return (
    <div className="flex flex-col gap-4">
      {issued?.secret && (
        <>
          {issued.message && <Alert tone="success">{issued.message}</Alert>}
          <CredentialsPanel secret={issued.secret} />
        </>
      )}
      {[rotateState, reconnectState].map((s, i) => (!s.ok && s.message ? <Alert key={i}>{s.message}</Alert> : null))}
      {disconnectState.message && <Alert tone={disconnectState.ok ? "success" : "danger"}>{disconnectState.message}</Alert>}

      <div className="flex flex-wrap gap-2">
        {status === "disconnected" ? (
          <form action={reconnect}>
            <input type="hidden" name="storeId" value={storeId} />
            <SubmitButton pendingLabel="Reconnecting…">Reconnect</SubmitButton>
          </form>
        ) : (
          <>
            <form action={rotate}>
              <input type="hidden" name="storeId" value={storeId} />
              <SubmitButton variant="secondary" pendingLabel="Issuing key…">
                Rotate server key
              </SubmitButton>
            </form>
            {!confirming && (
              <Button type="button" variant="danger" onClick={() => setConfirming(true)}>
                Disconnect…
              </Button>
            )}
          </>
        )}
      </div>

      {confirming && status !== "disconnected" && (
        <form action={disconnect} className="flex flex-col gap-3 rounded-lg border border-danger-700/30 bg-danger-50 p-4">
          <input type="hidden" name="storeId" value={storeId} />
          <p className="text-sm text-danger-700">
            Disconnecting revokes all server keys. New events from this store will be rejected and automations for it will stop.
            Events already received are kept.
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
