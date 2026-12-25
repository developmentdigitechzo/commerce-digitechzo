"use client";

import { useActionState, useState } from "react";
import { addDomainAction, removeDomainAction, setPrimaryAction, unpublishStoreAction, verifyDomainAction } from "@/server/actions/domains";
import { Alert, Button, Field, Input } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";

export function AddDomainForm({ storeId }: { storeId: string }) {
  const [state, form] = useKeptForm(addDomainAction, { resetOnSuccess: true });
  const fe = state.fieldErrors ?? {};
  // The confirmation box appears only for international names: typed with non-ASCII letters, or after the server asked.
  const [typed, setTyped] = useState("");
  // After a successful add the input is emptied, so the confirmation box must go too (adjust state while rendering, not in an effect).
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.ok) setTyped("");
  }
  const needsAck = /[^\x00-\x7f]/.test(typed) || /(^|\.)xn--/i.test(typed) || Boolean(fe.acknowledgeIdn);
  return (
    <form {...form} className="flex flex-col gap-3 rounded-[1.5rem] border-2 border-dashed border-hue bg-hue-soft p-4 sm:p-5" noValidate data-testid="add-domain-form">
      <input type="hidden" name="storeId" value={storeId} />
      <Field label="Your domain" name="hostname" error={fe.hostname} hint="For example shop.example.com. Enter the name only, without https://.">
        <Input name="hostname" defaultValue={state.ok ? "" : (state.values?.hostname ?? "")} invalid={!!fe.hostname} autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode="url" maxLength={253} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      {needsAck && (
        <div className="flex flex-col gap-1" data-testid="idn-ack">
          <label className="flex items-start gap-2 text-sm text-graphite-800">
            <input type="checkbox" name="acknowledgeIdn" className="mt-1" />
            <span>I own this exact domain. I understand it uses international characters that can look like another address.</span>
          </label>
          {fe.acknowledgeIdn && <p className="text-sm text-danger-700" role="alert">{fe.acknowledgeIdn}</p>}
        </div>
      )}
      {state.message && !fe.hostname && !fe.acknowledgeIdn && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div>
        <SubmitButton pendingLabel="Adding…">
          <span className="inline-flex items-center gap-2">
            <Icon name="add" size="sm" /> Add domain
          </span>
        </SubmitButton>
      </div>
    </form>
  );
}

export function VerifyForm({ storeId, domainId }: { storeId: string; domainId: string }) {
  const [state, action] = useActionState(verifyDomainAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="domainId" value={domainId} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="Checking DNS…">
        <span className="inline-flex items-center gap-2">
          <Icon name="search" size="sm" /> Check DNS
        </span>
      </SubmitButton>
      {state.message && <Alert tone={state.ok ? "success" : "warning"}>{state.message}</Alert>}
    </form>
  );
}

export function PrimaryForm({ storeId, domainId, label }: { storeId: string; domainId: string; label: string }) {
  const [state, action] = useActionState(setPrimaryAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="domainId" value={domainId} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">
        <span className="inline-flex items-center gap-2">
          <Icon name="check" size="sm" /> {label}
        </span>
      </SubmitButton>
      {state.message && !state.ok && <Alert tone="danger">{state.message}</Alert>}
    </form>
  );
}

/** Two-step removal: the first press asks, the second removes. */
export function RemoveForm({ storeId, domainId, hostname }: { storeId: string; domainId: string; hostname: string }) {
  const [state, action] = useActionState(removeDomainAction, { ok: false });
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button type="button" variant="danger" size="sm" onClick={() => setAsking(true)}>
        <Icon name="close" size="sm" /> Remove
      </Button>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-2 rounded-md border border-danger-700/30 bg-danger-50 p-3">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="domainId" value={domainId} />
      <p className="text-sm text-danger-700">Remove {hostname}? Visitors to it will no longer reach your store.</p>
      {state.message && !state.ok && <Alert tone="danger">{state.message}</Alert>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton variant="danger" size="sm" pendingLabel="Removing…">Yes, remove</SubmitButton>
        <Button type="button" variant="secondary" size="sm" onClick={() => setAsking(false)}>Keep it</Button>
      </div>
    </form>
  );
}

/** Unpublish with an explicit confirmation step (it hides the whole storefront from shoppers). */
export function UnpublishForm({ storeId }: { storeId: string }) {
  const [state, action] = useActionState(unpublishStoreAction, { ok: false });
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      {!asking && !state.ok && (
        <div>
          <Button type="button" variant="danger" onClick={() => setAsking(true)} data-testid="unpublish-start">
            <Icon name="close" size="sm" /> Unpublish store
          </Button>
        </div>
      )}
      {asking && !state.ok && (
        <form action={action} className="flex flex-col gap-3 rounded-md border border-danger-700/30 bg-danger-50 p-3" data-testid="unpublish-confirm">
          <input type="hidden" name="storeId" value={storeId} />
          <p className="text-sm text-danger-700">
            Unpublish your store? Shoppers will see “not open yet” on every address, and search engines are told not to index it. You can publish again later.
          </p>
          {state.message && <Alert tone="danger">{state.message}</Alert>}
          <div className="flex flex-wrap gap-2">
            <SubmitButton variant="danger" pendingLabel="Unpublishing…">Yes, unpublish</SubmitButton>
            <Button type="button" variant="secondary" onClick={() => setAsking(false)}>Keep it published</Button>
          </div>
        </form>
      )}
      {state.ok && state.message && <Alert tone="success">{state.message}</Alert>}
    </div>
  );
}
