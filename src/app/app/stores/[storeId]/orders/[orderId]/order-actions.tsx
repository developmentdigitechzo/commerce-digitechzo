"use client";

import { useActionState, useState } from "react";
import type { FormState } from "@/server/actions/result";
import { advanceOrderAction, cancelOrderAction, markCashCollectedAction, recordRefundAction } from "@/server/actions/orders";
import { shipOrderAction } from "@/server/actions/commerce";
import { Alert } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export interface OrderActionFlags {
  /** Next forward step the state machine allows, or null (terminal / cancelled). */
  next: { to: "confirmed" | "packed" | "shipped" | "delivered"; label: string } | null;
  /** Why the forward step is not possible right now (shown instead of a dead button). */
  nextBlockedReason: string | null;
  canCancel: boolean;
  canMarkCash: boolean;
  cashHint: string | null;
  canRefund: boolean;
}

/** Only what the server's state machine allows is offered; the server re-checks every action. */
export function OrderActions({ storeId, orderId, flags }: { storeId: string; orderId: string; flags: OrderActionFlags }) {
  // One message area showing the most recent result (older results must not shadow a newer one).
  const [latest, setLatest] = useState<FormState | null>(null);
  const track = (fn: (p: FormState, fd: FormData) => Promise<FormState>) => async (p: FormState, fd: FormData) => {
    const r = await fn(p, fd);
    setLatest(r);
    return r;
  };
  const [, advance] = useActionState(track(advanceOrderAction), { ok: false });
  const [, cancel] = useActionState(track(cancelOrderAction), { ok: false });
  const [, markCash] = useActionState(track(markCashCollectedAction), { ok: false });
  const [, refund] = useActionState(track(recordRefundAction), { ok: false });
  const [shipState, ship] = useActionState(track(shipOrderAction), { ok: false });
  const sfe = shipState.fieldErrors ?? {};
  const field = "min-h-11 rounded-md border border-graphite-400 px-3 text-base md:text-sm md:min-h-10";
  const none = !flags.next && !flags.canCancel && !flags.canMarkCash && !flags.canRefund;

  return (
    <div className="flex flex-col gap-4" data-testid="order-actions">
      {latest?.message && <Alert tone={latest.ok ? "success" : "danger"}>{latest.message}</Alert>}
      {none && !flags.nextBlockedReason && <p className="text-sm text-graphite-700">No further actions: this order has reached its final state.</p>}
      {flags.next?.to === "shipped" && (
        <form action={ship} className="flex flex-col gap-2" data-testid="ship-form" noValidate>
          <input type="hidden" name="storeId" value={storeId} />
          <input type="hidden" name="orderId" value={orderId} />
          <label htmlFor="ship-carrier" className="text-sm font-medium text-graphite-900">Carrier (optional)</label>
          <input id="ship-carrier" name="carrier" maxLength={80} defaultValue={shipState.values?.carrier ?? ""} className={field} />
          <label htmlFor="ship-number" className="text-sm font-medium text-graphite-900">Tracking number (optional)</label>
          <input id="ship-number" name="trackingNumber" maxLength={80} defaultValue={shipState.values?.trackingNumber ?? ""} className={field} />
          <label htmlFor="ship-url" className="text-sm font-medium text-graphite-900">Tracking link (optional)</label>
          <input id="ship-url" name="trackingUrl" type="url" inputMode="url" maxLength={500} placeholder="https://" defaultValue={shipState.values?.trackingUrl ?? ""} aria-invalid={sfe.trackingUrl ? true : undefined} className={field} />
          {sfe.trackingUrl && <p className="text-xs font-medium text-danger-700" role="alert">{sfe.trackingUrl}</p>}
          <p className="text-xs text-graphite-500">The customer sees these on the order page. Marking as shipped also issues the invoice number; a shipped order can no longer be cancelled.</p>
          <SubmitButton pendingLabel="Saving…">{flags.next.label}</SubmitButton>
        </form>
      )}
      {flags.next && flags.next.to !== "shipped" && (
        <form action={advance} className="flex flex-col gap-2">
          <input type="hidden" name="storeId" value={storeId} />
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="to" value={flags.next.to} />
          <SubmitButton pendingLabel="Saving…">{flags.next.label}</SubmitButton>
        </form>
      )}
      {flags.nextBlockedReason && <p className="text-sm text-graphite-700" data-testid="advance-blocked">{flags.nextBlockedReason}</p>}
      {flags.canMarkCash && (
        <form action={markCash} className="flex flex-col gap-1">
          <input type="hidden" name="storeId" value={storeId} />
          <input type="hidden" name="orderId" value={orderId} />
          <SubmitButton variant="secondary" pendingLabel="Saving…">Mark cash collected</SubmitButton>
        </form>
      )}
      {flags.cashHint && <p className="text-xs text-graphite-500">{flags.cashHint}</p>}
      {flags.canRefund && (
        <details className="rounded-md border border-graphite-200 p-3">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-graphite-900 md:min-h-8">Record a refund</summary>
          <form action={refund} className="mt-2 flex flex-col gap-2">
            <input type="hidden" name="storeId" value={storeId} />
            <input type="hidden" name="orderId" value={orderId} />
            <p className="text-sm text-graphite-700">Records a refund of everything still paid on this order. Only continue after you have already refunded the customer yourself. DigiTechzo does not move any money. This cannot be undone.</p>
            <SubmitButton variant="secondary" pendingLabel="Saving…">I have refunded the customer: record it</SubmitButton>
          </form>
        </details>
      )}
      {flags.canCancel && (
        <details className="rounded-md border border-graphite-200 p-3">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-danger-700 md:min-h-8">Cancel this order</summary>
          <form action={cancel} className="mt-2 flex flex-col gap-2">
            <input type="hidden" name="storeId" value={storeId} />
            <input type="hidden" name="orderId" value={orderId} />
            <label htmlFor="cancel-reason" className="text-sm font-medium text-graphite-900">Reason (optional)</label>
            <input id="cancel-reason" name="reason" maxLength={300} className="min-h-11 rounded-md border border-graphite-400 px-3 text-base md:text-sm md:min-h-10" />
            <p className="text-xs text-graphite-500">Cancelling returns the items to stock. This cannot be undone.</p>
            <SubmitButton variant="danger" pendingLabel="Cancelling…">Cancel order</SubmitButton>
          </form>
        </details>
      )}
    </div>
  );
}

