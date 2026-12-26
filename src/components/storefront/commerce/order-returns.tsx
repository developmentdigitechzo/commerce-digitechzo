"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatDateTime } from "@/lib/format";
import { newActionKey } from "@/lib/cart-storage";
import { formatMinor } from "@/lib/money";
import { requestReturnAction, type BuyerOrderDto } from "@/server/actions/checkout";
import { buyerReturnAction } from "@/server/actions/buyer";
import { sfOutline, sfPrimary } from "../parts";
import { sfInput } from "./fields";

const RETURN_TEXT: Record<string, string> = {
  requested: "Requested. Waiting for the store to answer.",
  approved: "Approved by the store. Send the items back as the store tells you.",
  rejected: "Declined by the store",
  received: "Items received by the store",
  refunded: "Refund recorded by the store",
  exchanged: "Exchange completed by the store",
};

/** Return requests for one order: what was asked and where it stands, plus the request form while the window is open. */
export type ReturnsOrder = Pick<BuyerOrderDto, "returns" | "returnPolicy" | "currency">;

/** Two ways in: the private order link (`token`), or a signed-in buyer's own order (`accountOrder`, its number). */
export function BuyerReturns({ slug, token = "", accountOrder, order: o, timezone = null, onUpdated }: { slug: string; token?: string; accountOrder?: number; order: ReturnsOrder; timezone?: string | null; onUpdated?: (o: BuyerOrderDto) => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const key = useRef<string>("");
  const policy = o.returnPolicy;
  const returnable = policy.items.filter((i) => i.returnableQuantity > 0);
  if (o.returns.length === 0 && policy.windowDays === null) return null;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    const items = returnable
      .map((i) => ({ orderItemId: i.orderItemId, quantity: Number(fd.get(`qty-${i.orderItemId}`) ?? 0) }))
      .filter((i) => Number.isInteger(i.quantity) && i.quantity > 0);
    const reason = String(fd.get("reason") ?? "").trim();
    if (items.length === 0) return setMessage("Choose at least one item and a quantity to return.");
    if (reason.length < 3) return setMessage("Tell the store why you are returning this.");
    setBusy(true);
    setMessage(null);
    if (!key.current) key.current = newActionKey("ret");
    try {
      const request = { items, reason, resolution: fd.get("resolution") === "exchange" ? ("exchange" as const) : ("refund" as const), idempotencyKey: key.current };
      const res = accountOrder ? await buyerReturnAction({ slug, orderNumber: accountOrder, ...request }) : await requestReturnAction({ slug, token, ...request });
      if (res.ok) {
        key.current = "";
        setOpen(false);
        setSent(true);
        if (res.data && onUpdated) onUpdated(res.data);
        else router.refresh();
      } else setMessage(res.message);
    } catch {
      setMessage("We could not reach the store. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <section className="mt-8" aria-labelledby="returns-title" data-testid="buyer-returns">
      <h2 id="returns-title" className="font-sf-display text-xl text-sf-text">Returns</h2>
      {o.returns.length > 0 && (
        <ul className="mt-3 flex flex-col gap-3" data-testid="return-list">
          {o.returns.map((r) => (
            <li key={r.id} className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text">
              <p className="font-medium" data-testid="return-status">{RETURN_TEXT[r.status] ?? r.status}</p>
              <p className="text-sf-muted">
                {r.resolution === "exchange" ? "Exchange" : "Refund"} requested {formatDateTime(r.createdAt, timezone)}: {r.items.map((i) => `${i.productName} × ${i.quantity}`).join(", ")}
              </p>
              {r.merchantNote && <p className="mt-1">Note from the store: {r.merchantNote}</p>}
              {r.status === "refunded" && r.refundMinor > 0 && (
                <p className="mt-1" data-testid="return-refund">
                  Refund recorded: {formatMinor(r.refundMinor, o.currency)}. The store sends the money itself; ask the store if it has not arrived.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {sent && <p role="status" className="mt-3 text-sm text-sf-text" data-testid="return-sent">Your request was sent to the store. Nothing is refunded until the store approves it and records the refund.</p>}
      {!token && !accountOrder ? (
        policy.windowDays !== null && <p className="mt-3 text-sm text-sf-muted">Open your private order link to request a return.</p>
      ) : !policy.canRequest ? (
        policy.reason && <p className="mt-3 text-sm text-sf-muted" data-testid="return-unavailable">{policy.reason}</p>
      ) : !open ? (
        <div className="mt-3">
          <p className="text-sm text-sf-muted">
            This store accepts return requests for {policy.windowDays} day{policy.windowDays === 1 ? "" : "s"} after delivery{policy.until ? ` (until ${formatDateTime(policy.until, timezone)})` : ""}.
          </p>
          <button type="button" onClick={() => setOpen(true)} className={`${sfOutline} mt-3`} data-testid="return-open">
            Request a return
          </button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="mt-3 flex animate-rise-in flex-col gap-4 rounded-sf bg-sf-surface p-4 sm:p-6" data-testid="return-form">
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium text-sf-text">What are you returning?</legend>
            {returnable.map((i) => (
              <label key={i.orderItemId} htmlFor={`qty-${i.orderItemId}`} className="flex items-center justify-between gap-3 text-sm text-sf-text">
                <span className="min-w-0 break-words">
                  {i.productName}
                  {i.variantTitle && i.variantTitle.toLowerCase() !== "default" ? ` (${i.variantTitle})` : ""}
                  <span className="block text-xs text-sf-muted">Up to {i.returnableQuantity}</span>
                </span>
                <select id={`qty-${i.orderItemId}`} name={`qty-${i.orderItemId}`} defaultValue="0" className={`${sfInput} w-24`} aria-label={`Quantity of ${i.productName} to return`}>
                  {Array.from({ length: Math.min(i.returnableQuantity, 50) + 1 }, (_, n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="return-reason" className="text-sm font-medium text-sf-text">Reason</label>
            <textarea id="return-reason" name="reason" rows={3} maxLength={500} required className={`${sfInput} py-2`} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="return-resolution" className="text-sm font-medium text-sf-text">What would you like?</label>
            <select id="return-resolution" name="resolution" defaultValue="refund" className={sfInput}>
              <option value="refund">A refund</option>
              <option value="exchange">An exchange</option>
            </select>
          </div>
          {message && <p role="alert" className="text-sm font-medium text-sf-text" data-testid="return-error">! {message}</p>}
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className={`${sfPrimary} disabled:opacity-50`} data-testid="return-submit">
              {busy ? "Sending…" : "Send request"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center text-sm underline text-sf-text">Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
