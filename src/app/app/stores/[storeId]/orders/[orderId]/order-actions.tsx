"use client";

import { useState } from "react";
import { unstable_rethrow } from "next/navigation";
import { useKeptForm } from "@/components/use-kept-form";
import type { FormState } from "@/server/actions/result";
import { advanceOrderAction, cancelOrderAction, markCashCollectedAction, recordRefundAction } from "@/server/actions/orders";
import { shipOrderAction } from "@/server/actions/commerce";
import { Alert, Field, Input } from "@/components/ui";
import { Fold } from "@/components/commerce/pieces";
import { SubmitButton } from "@/components/submit-button";

export interface OrderActionFlags {
  /** Next forward step the state machine allows, or null (terminal / cancelled). */
  /** The customer collects the order: no carrier or tracking is asked for. */
  pickup?: boolean;
  next: { to: "confirmed" | "packed" | "shipped" | "delivered"; label: string } | null;
  /** Why the forward step is not possible right now (shown instead of a dead button). */
  nextBlockedReason: string | null;
  canCancel: boolean;
  canMarkCash: boolean;
  cashHint: string | null;
  canRefund: boolean;
}

const BIG = "min-h-14 w-full rounded-2xl !text-base !font-bold";

/** Only what the server's state machine allows is offered; the server re-checks every action. */
export function OrderActions({ storeId, orderId, flags }: { storeId: string; orderId: string; flags: OrderActionFlags }) {
  // One message area showing the most recent result (older results must not shadow a newer one).
  const [latest, setLatest] = useState<FormState | null>(null);
  const track = (fn: (p: FormState, fd: FormData) => Promise<FormState>) => async (p: FormState, fd: FormData) => {
    let r: FormState;
    try {
      r = await fn(p, fd);
    } catch (e) {
      unstable_rethrow(e);
      r = { ok: false, message: "We could not reach the server, so this may not be saved. Check your connection, refresh to see the current status, then try again." };
    }
    setLatest(r);
    return r;
  };
  const [, advance] = useKeptForm(track(advanceOrderAction));
  const [, cancel] = useKeptForm(track(cancelOrderAction));
  const [, markCash] = useKeptForm(track(markCashCollectedAction));
  const [, refund] = useKeptForm(track(recordRefundAction));
  const [shipState, ship] = useKeptForm(track(shipOrderAction));
  const sfe = shipState.fieldErrors ?? {};
  const none = !flags.next && !flags.canCancel && !flags.canMarkCash && !flags.canRefund;

  return (
    <div className="flex flex-col gap-4" data-testid="order-actions">
      {latest?.message && <Alert tone={latest.ok ? "success" : "danger"}>{latest.message}</Alert>}
      {none && !flags.nextBlockedReason && <p className="text-sm text-graphite-700">No further actions: this order has reached its final state.</p>}
      {flags.next?.to === "shipped" && (
        <form {...ship} className="flex flex-col gap-3" data-testid="ship-form" noValidate>
          <input type="hidden" name="storeId" value={storeId} />
          <input type="hidden" name="orderId" value={orderId} />
          {!flags.pickup && (
          <>
          <Field label="Carrier (optional)" name="ship-carrier">
            <Input id="ship-carrier" name="carrier" maxLength={80} defaultValue={shipState.values?.carrier ?? ""} />
          </Field>
          <Field label="Tracking number (optional)" name="ship-number">
            <Input id="ship-number" name="trackingNumber" maxLength={80} defaultValue={shipState.values?.trackingNumber ?? ""} />
          </Field>
          <Field label="Tracking link (optional)" name="ship-url" error={sfe.trackingUrl}>
            <Input id="ship-url" name="trackingUrl" type="url" inputMode="url" maxLength={500} placeholder="https://" defaultValue={shipState.values?.trackingUrl ?? ""} invalid={!!sfe.trackingUrl} />
          </Field>
          </>
          )}
          <p className="text-xs text-graphite-700">{flags.pickup ? "The customer sees this on the order page. It also issues the invoice number; the order can no longer be cancelled after this." : "The customer sees these on the order page. Marking as shipped also issues the invoice number; a shipped order can no longer be cancelled."}</p>
          <SubmitButton pendingLabel="Saving…" className={BIG}>{flags.next.label}</SubmitButton>
        </form>
      )}
      {flags.next && flags.next.to !== "shipped" && (
        <form {...advance} className="flex flex-col gap-2">
          <input type="hidden" name="storeId" value={storeId} />
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="to" value={flags.next.to} />
          <SubmitButton pendingLabel="Saving…" className={BIG}>{flags.next.label}</SubmitButton>
        </form>
      )}
      {flags.nextBlockedReason && <p className="text-sm text-graphite-700" data-testid="advance-blocked">{flags.nextBlockedReason}</p>}
      {flags.canMarkCash && (
        <form {...markCash} className="flex flex-col gap-1">
          <input type="hidden" name="storeId" value={storeId} />
          <input type="hidden" name="orderId" value={orderId} />
          <SubmitButton variant="secondary" pendingLabel="Saving…" className={BIG}>Mark cash collected</SubmitButton>
        </form>
      )}
      {flags.cashHint && <p className="text-xs text-graphite-700">{flags.cashHint}</p>}
      {flags.canRefund && (
        <Fold summary="Record a refund" icon="billing">
          <form {...refund} className="flex flex-col gap-2">
            <input type="hidden" name="storeId" value={storeId} />
            <input type="hidden" name="orderId" value={orderId} />
            <p className="text-sm text-graphite-700">Records a refund of everything still paid on this order. Only continue after you have already refunded the customer yourself. DigiTechzo does not move any money. This cannot be undone.</p>
            <SubmitButton variant="secondary" pendingLabel="Saving…">I have refunded the customer: record it</SubmitButton>
          </form>
        </Fold>
      )}
      {flags.canCancel && (
        <Fold summary="Cancel this order" icon="error" danger>
          <form {...cancel} className="flex flex-col gap-2">
            <input type="hidden" name="storeId" value={storeId} />
            <input type="hidden" name="orderId" value={orderId} />
            <Field label="Reason (optional)" name="cancel-reason">
              <Input id="cancel-reason" name="reason" maxLength={300} />
            </Field>
            <p className="text-xs text-graphite-700">Cancelling returns the items to stock. This cannot be undone.</p>
            <SubmitButton variant="danger" pendingLabel="Cancelling…">Cancel order</SubmitButton>
          </form>
        </Fold>
      )}
    </div>
  );
}

