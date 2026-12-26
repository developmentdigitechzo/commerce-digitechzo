import Link from "@/components/link";
import { completeExchangeAction, decideReturnAction, receiveReturnAction, refundReturnAction } from "@/server/actions/commerce";
import type { ReturnWithItems } from "@/server/modules/order-returns";
import { AField, ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { Icon } from "@/components/icons";
import { Journey, type Stop } from "@/components/commerce/journey";
import { Fold, ProductPicture } from "@/components/commerce/pieces";
import { cx, inputClass } from "@/components/ui";

export const RETURN_LABEL: Record<string, string> = {
  requested: "Requested",
  approved: "Approved, waiting for the items",
  rejected: "Rejected",
  received: "Items received",
  refunded: "Refund recorded",
  exchanged: "Exchange completed",
};

const STOPS: Stop[] = [
  { key: "requested", label: "Asked", icon: "messages" },
  { key: "approved", label: "Approved", icon: "check" },
  { key: "received", label: "Items back", icon: "inventory" },
];
const LAST: Record<string, Stop> = {
  refunded: { key: "refunded", label: "Refund recorded", icon: "billing" },
  exchanged: { key: "exchanged", label: "Exchanged", icon: "retry" },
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
  const waiting = r.status === "requested" || r.status === "approved" || r.status === "received";
  return (
    <li className="hue-coral min-w-0 overflow-hidden rounded-[var(--radius-card)] border border-graphite-200 bg-white p-4 text-sm shadow-e1 sm:p-5" data-testid="return-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-lg font-bold leading-6 text-navy-900">{r.resolution === "exchange" ? "Exchange" : "Refund"} request</p>
          <p className="text-xs text-graphite-700">
            {orderNumber !== undefined && (
              <>
                <Link href={`/app/stores/${storeId}/orders/${r.orderId}`} className="inline-flex min-h-11 items-center font-semibold text-hue-ink underline underline-offset-4 md:min-h-0">Order #{orderNumber}</Link>{" · "}
              </>
            )}
            Requested {formatDateTime(r.createdAt, timezone)}
          </p>
        </div>
        <span data-testid="return-state" className={cx("rounded-full px-3 py-1 text-xs font-semibold", r.status === "rejected" ? "bg-graphite-100 text-graphite-700" : waiting ? "bg-navy-900 text-white" : "bg-success-50 text-success-700")}>{RETURN_LABEL[r.status] ?? r.status}</span>
      </div>
      {r.status !== "rejected" && (
        <div className="-mx-1 my-4 rounded-2xl bg-graphite-50 px-1 py-2.5">
          <Journey label="Return progress" current={r.status} stops={[...STOPS, LAST[r.status] ?? (r.resolution === "exchange" ? LAST.exchanged! : LAST.refunded!)]} />
        </div>
      )}
      <ul className="mt-3 flex flex-col gap-2">
        {r.items.map((i) => (
          <li key={i.id} className="flex items-center gap-3">
            <ProductPicture name={i.productName} className="h-12 w-12 shrink-0 rounded-2xl" />
            <span className="min-w-0 break-words font-semibold text-navy-900">
              {i.productName}{i.variantTitle && i.variantTitle.toLowerCase() !== "default" ? ` (${i.variantTitle})` : ""} × {i.quantity}
            </span>
          </li>
        ))}
      </ul>
      <blockquote className="mt-3 rounded-2xl rounded-tl-md bg-hue-soft px-4 py-2.5">
        <span className="block text-xs font-medium text-hue-ink">Reason from the customer</span>
        <span className="block break-words text-navy-900">{r.reason}</span>
      </blockquote>
      {r.merchantNote && (
        <blockquote className="ml-6 mt-2 rounded-2xl rounded-tr-md bg-graphite-100 px-4 py-2.5">
          <span className="block text-xs font-medium text-graphite-700">Your note (the customer sees it)</span>
          <span className="block break-words text-navy-900">{r.merchantNote}</span>
        </blockquote>
      )}
      {r.status === "refunded" && (
        <p className="mt-3 flex gap-2 rounded-2xl bg-success-50 px-4 py-3 text-navy-900" data-testid="return-refund-recorded">
          <Icon name="success" className="mt-0.5 shrink-0 text-success-700" />
          <span>
          Refund recorded: {formatMinor(r.refundMinor, currency)}. DigiTechzo did not send this money; you pay the customer yourself.</span>
        </p>
      )}
      {canManage && r.status === "requested" && (
        <div className="mt-4 flex flex-col gap-3">
          <ActionForm action={decideReturnAction} testId="return-approve">
            {hidden}
            <input type="hidden" name="decision" value="approved" />
            <AField label="Note for the customer (optional)" name="note" maxLength={500} hint="For example where to send the items." />
            <div><SubmitButton pendingLabel="Saving…">Approve return</SubmitButton></div>
          </ActionForm>
          <Fold summary="Reject instead" icon="error" danger>
          <ActionForm action={decideReturnAction} testId="return-reject">
            {hidden}
            <input type="hidden" name="decision" value="rejected" />
            <AField label="Reason for rejecting (the customer sees it)" name="note" maxLength={500} />
            <div><SubmitButton variant="danger" pendingLabel="Saving…">Reject return</SubmitButton></div>
          </ActionForm>
          </Fold>
        </div>
      )}
      {canManage && r.status === "approved" && (
        <ActionForm action={receiveReturnAction} testId="return-receive" className="mt-4 flex flex-col gap-3">
          {hidden}
          <p className="font-medium text-graphite-900">The items came back. What happens to each one?</p>
          {r.items.map((i) => (
            <label key={i.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{i.productName} × {i.quantity}</span>
              <select name={`item-${i.id}`} defaultValue="restock" className={cx(inputClass(), "!w-auto")} aria-label={`What to do with ${i.productName}`}>
                <option value="restock">Put back in stock</option>
                <option value="write_off">Write off as damaged</option>
              </select>
            </label>
          ))}
          <div><SubmitButton pendingLabel="Saving…">Mark items received</SubmitButton></div>
        </ActionForm>
      )}
      {canManage && r.status === "received" && (
        <div className="mt-4 flex flex-col gap-3">
          {canRefund ? (
            <ActionForm action={refundReturnAction} testId="return-refund-form">
              {hidden}
              <p className="text-graphite-700">
                Records a refund for the returned items, worked out from what the customer paid for them (their share of any discount and tax included; delivery fees are not). Send the money yourself first: DigiTechzo does not move money.
              </p>
              <div><SubmitButton pendingLabel="Saving…">I have refunded the customer: record it</SubmitButton></div>
            </ActionForm>
          ) : (
            <p className="text-graphite-700">Recording the refund needs a role that can record refunds (owner, admin or manager).</p>
          )}
          <Fold summary="Close as an exchange" icon="retry">
          <ActionForm action={completeExchangeAction} testId="return-exchange-form">
            {hidden}
            <AField label="Note (optional)" name="note" maxLength={500} hint="Send the replacement as a new order. Nothing is refunded." />
            <div><SubmitButton variant="secondary" pendingLabel="Saving…">Mark exchange completed</SubmitButton></div>
          </ActionForm>
          </Fold>
        </div>
      )}
    </li>
  );
}
