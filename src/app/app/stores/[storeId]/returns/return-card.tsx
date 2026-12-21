import Link from "next/link";
import { completeExchangeAction, decideReturnAction, receiveReturnAction, refundReturnAction } from "@/server/actions/commerce";
import type { ReturnWithItems } from "@/server/modules/order-returns";
import { AField, ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { Pill } from "../commerce-shared";

export const RETURN_LABEL: Record<string, string> = {
  requested: "Requested",
  approved: "Approved, waiting for the items",
  rejected: "Rejected",
  received: "Items received",
  refunded: "Refund recorded",
  exchanged: "Exchange completed",
};

/**
 * One return with only the steps its current state allows (the server's state machine re-checks each one).
 * "Refund recorded" means the amount was written to the order; the merchant sends the money themselves.
 */
export function ReturnCard({
  r,
  storeId,
  currency,
  timezone,
  orderNumber,
  canManage,
  canRefund,
}: {
  r: ReturnWithItems;
  storeId: string;
  currency: string;
  timezone: string;
  orderNumber?: number;
  canManage: boolean;
  canRefund: boolean;
}) {
  const hidden = (
    <>
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="orderId" value={r.orderId} />
      <input type="hidden" name="returnId" value={r.id} />
    </>
  );
  return (
    <li className="px-4 py-4 text-sm" data-testid="return-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-graphite-900">
          {orderNumber !== undefined && (
            <>
              <Link href={`/app/stores/${storeId}/orders/${r.orderId}`} className="text-accent-700 hover:underline">Order #{orderNumber}</Link>{" · "}
            </>
          )}
          {r.resolution === "exchange" ? "Exchange" : "Refund"} request
        </span>
        <span data-testid="return-state"><Pill tone={r.status === "requested" || r.status === "approved" || r.status === "received" ? "on" : "off"}>{RETURN_LABEL[r.status] ?? r.status}</Pill></span>
      </div>
      <p className="mt-1 text-graphite-700">{r.items.map((i) => `${i.productName}${i.variantTitle && i.variantTitle.toLowerCase() !== "default" ? ` (${i.variantTitle})` : ""} × ${i.quantity}`).join(", ")}</p>
      <p className="text-graphite-700">Reason from the customer: {r.reason}</p>
      {r.merchantNote && <p className="text-graphite-700">Your note (the customer sees it): {r.merchantNote}</p>}
      <p className="text-xs text-graphite-500">Requested {formatDateTime(r.createdAt, timezone)}</p>
      {r.status === "refunded" && (
        <p className="mt-1 text-graphite-900" data-testid="return-refund-recorded">
          Refund recorded: {formatMinor(r.refundMinor, currency)}. DigiTechzo did not send this money; you pay the customer yourself.
        </p>
      )}
      {canManage && r.status === "requested" && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <ActionForm action={decideReturnAction} testId="return-approve">
            {hidden}
            <input type="hidden" name="decision" value="approved" />
            <AField label="Note for the customer (optional)" name="note" maxLength={500} hint="For example where to send the items." />
            <div><SubmitButton size="sm" pendingLabel="Saving…">Approve return</SubmitButton></div>
          </ActionForm>
          <ActionForm action={decideReturnAction} testId="return-reject">
            {hidden}
            <input type="hidden" name="decision" value="rejected" />
            <AField label="Reason for rejecting (the customer sees it)" name="note" maxLength={500} />
            <div><SubmitButton variant="danger" size="sm" pendingLabel="Saving…">Reject return</SubmitButton></div>
          </ActionForm>
        </div>
      )}
      {canManage && r.status === "approved" && (
        <ActionForm action={receiveReturnAction} testId="return-receive" className="mt-3 flex flex-col gap-3">
          {hidden}
          <p className="font-medium text-graphite-900">The items came back. What happens to each one?</p>
          {r.items.map((i) => (
            <label key={i.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{i.productName} × {i.quantity}</span>
              <select name={`item-${i.id}`} defaultValue="restock" className="min-h-11 rounded-md border border-graphite-400 bg-white px-2 text-base md:min-h-9 md:text-sm" aria-label={`What to do with ${i.productName}`}>
                <option value="restock">Put back in stock</option>
                <option value="write_off">Write off as damaged</option>
              </select>
            </label>
          ))}
          <div><SubmitButton size="sm" pendingLabel="Saving…">Mark items received</SubmitButton></div>
        </ActionForm>
      )}
      {canManage && r.status === "received" && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {canRefund ? (
            <ActionForm action={refundReturnAction} testId="return-refund-form">
              {hidden}
              <p className="text-graphite-700">
                Records a refund for the returned items, worked out from what the customer paid for them (their share of any discount and tax included; delivery fees are not). Send the money yourself first: DigiTechzo does not move money.
              </p>
              <div><SubmitButton size="sm" pendingLabel="Saving…">I have refunded the customer: record it</SubmitButton></div>
            </ActionForm>
          ) : (
            <p className="text-graphite-700">Recording the refund needs a role that can record refunds (owner, admin or manager).</p>
          )}
          <ActionForm action={completeExchangeAction} testId="return-exchange-form">
            {hidden}
            <AField label="Close as an exchange instead (note, optional)" name="note" maxLength={500} hint="Send the replacement as a new order. Nothing is refunded." />
            <div><SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">Mark exchange completed</SubmitButton></div>
          </ActionForm>
        </div>
      )}
    </li>
  );
}
