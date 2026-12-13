"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { readOrderProof, saveOrderProof, useHydrated } from "@/lib/cart-storage";
import { lookupOrderAction, simulateTestPaymentAction, type BuyerOrderDto } from "@/server/actions/checkout";
import { SfButtonLink, makeHref, type SfClientContext } from "../parts";
import { SfField, SfInput } from "./fields";

type View =
  | { kind: "loading" }
  | { kind: "ask"; message?: string }
  | { kind: "order"; order: BuyerOrderDto };

const STATUS_TEXT: Record<string, string> = {
  placed: "Placed. The store has not confirmed it yet.",
  confirmed: "Confirmed by the store",
  packed: "Packed by the store",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
const PAYMENT_TEXT: Record<string, string> = {
  pay_on_delivery: "Pay on delivery (nothing paid yet)",
  awaiting_payment: "Awaiting payment (not paid yet)",
  paid: "Paid",
  failed: "Payment failed",
  cancelled: "Payment cancelled",
  refunded: "Refund recorded by the store",
};

export function OrderView({ ctx: base, orderNumber }: { ctx: SfClientContext; orderNumber: string }) {
  const ctx = { ...base, href: makeHref(base.basePath) };
  const hydrated = useHydrated();
  const stored = hydrated && orderNumber ? readOrderProof(ctx.slug, orderNumber) : "";
  const [loaded, setLoaded] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (n: string, proof: string) => {
      const res = await lookupOrderAction({ slug: base.slug, orderNumber: n, proof });
      if (res.ok) {
        saveOrderProof(base.slug, res.data.orderNumber, proof);
        setLoaded({ kind: "order", order: res.data });
      } else {
        setLoaded({ kind: "ask", message: res.message });
      }
    },
    [base.slug],
  );

  // First read after navigation: the buyer's proof for this order lives in this tab only.
  useEffect(() => {
    if (!stored || !orderNumber) return;
    let cancelled = false;
    void lookupOrderAction({ slug: ctx.slug, orderNumber, proof: stored }).then((res) => {
      if (cancelled) return;
      setLoaded(res.ok ? { kind: "order", order: res.data } : { kind: "ask", message: res.message });
    });
    return () => {
      cancelled = true;
    };
  }, [ctx.slug, stored, orderNumber]);

  async function onLookup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    await load(String(fd.get("orderNumber") ?? ""), String(fd.get("proof") ?? "").trim().toLowerCase());
    setBusy(false);
  }

  const view: View = loaded ?? (!hydrated || stored ? { kind: "loading" } : { kind: "ask" });

  if (view.kind === "loading") {
    return <div className="h-40 animate-pulse rounded-sf bg-sf-surface motion-reduce:animate-none" role="status" aria-label="Loading your order" data-testid="order-loading" />;
  }
  if (view.kind === "ask") {
    return (
      <section className="mx-auto max-w-md" aria-labelledby="order-lookup-title" data-testid="order-lookup">
        <h1 id="order-lookup-title" className="font-sf-display text-3xl text-sf-text">Find your order</h1>
        <p className="mt-2 text-sm text-sf-muted">Enter your order number and the email or phone number you used at checkout.</p>
        {view.message && <p role="alert" className="mt-4 rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="lookup-error">{view.message}</p>}
        <form onSubmit={onLookup} className="mt-6 flex flex-col gap-4" noValidate>
          <SfField label="Order number" name="orderNumber">
            <SfInput name="orderNumber" inputMode="numeric" maxLength={12} defaultValue={orderNumber} required />
          </SfField>
          <SfField label="Email or phone used at checkout" name="proof">
            <SfInput name="proof" maxLength={254} required autoComplete="email" />
          </SfField>
          <button type="submit" disabled={busy} className="on-primary inline-flex min-h-11 items-center justify-center rounded-sf bg-sf-primary px-6 text-sm font-medium text-sf-on-primary hover:opacity-90 disabled:opacity-50">
            {busy ? "Looking…" : "Find order"}
          </button>
        </form>
      </section>
    );
  }

  const o = view.order;
  const proof = readOrderProof(ctx.slug, o.orderNumber);
  const headline = headlineFor(o);
  const a = o.shippingAddress;
  return (
    <section aria-labelledby="order-title" className="mx-auto max-w-3xl" data-testid="order-page">
      <p className="text-sm text-sf-muted">Order</p>
      <h1 id="order-title" className="font-sf-display text-3xl text-sf-text sm:text-4xl" data-testid="order-number">#{o.orderNumber}</h1>
      <div className="mt-5 rounded-sf border border-sf-border bg-sf-surface p-5" role="status" data-testid="order-headline">
        <p className="text-lg font-medium text-sf-text" data-testid="order-headline-title">{headline.title}</p>
        <p className="mt-1 text-sm text-sf-text">{headline.body}</p>
        {o.testPaymentAvailable && (
          <div className="mt-4 border-t border-sf-border pt-4">
            <p className="text-sm text-sf-muted">Development only: this store uses a test payment provider. No real money moves.</p>
            <button
              type="button"
              disabled={busy}
              data-testid="simulate-payment"
              onClick={async () => {
                setBusy(true);
                const res = await simulateTestPaymentAction({ slug: ctx.slug, orderNumber: o.orderNumber, proof });
                if (res.ok) setLoaded({ kind: "order", order: res.data });
                else setLoaded({ kind: "ask", message: res.message });
                setBusy(false);
              }}
              className="mt-2 inline-flex min-h-11 items-center rounded-sf border border-sf-primary px-4 text-sm font-medium text-sf-primary hover:bg-sf-bg disabled:opacity-50"
            >
              Simulate test payment
            </button>
          </div>
        )}
        <button type="button" onClick={() => void load(String(o.orderNumber), proof)} className="mt-3 inline-flex min-h-11 items-center text-sm underline text-sf-text">
          Refresh status
        </button>
      </div>

      <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
        <Meta label="Order status" value={STATUS_TEXT[o.status] ?? o.status} testId="order-status" />
        <Meta label="Payment" value={`${o.paymentMethod === "cod" ? "Cash on delivery" : "Online"}: ${PAYMENT_TEXT[o.paymentStatus] ?? o.paymentStatus}`} testId="order-payment" />
        <Meta label="Placed" value={formatDateTime(o.placedAt)} />
      </dl>

      <h2 className="mt-8 font-sf-display text-xl text-sf-text">Items</h2>
      <ul className="mt-3 divide-y divide-sf-border border-y border-sf-border" data-testid="order-items">
        {o.items.map((i, idx) => (
          <li key={idx} className="flex justify-between gap-4 py-3 text-sm text-sf-text">
            <span className="min-w-0 break-words">
              {i.productName}
              {i.variantTitle && i.variantTitle.toLowerCase() !== "default" ? ` (${i.variantTitle})` : ""} × {i.quantity}
            </span>
            <span className="shrink-0 tabular-nums">{formatMinor(i.lineTotalMinor, o.currency)}</span>
          </li>
        ))}
      </ul>
      <dl className="ml-auto mt-4 flex max-w-xs flex-col gap-2 text-sm">
        <Line label="Subtotal" value={formatMinor(o.subtotalMinor, o.currency)} />
        <Line label="Shipping" value={o.shippingMinor === 0 ? "No charge" : formatMinor(o.shippingMinor, o.currency)} />
        {o.taxMinor > 0 && <Line label={o.taxInclusive ? "Tax (included)" : "Tax"} value={formatMinor(o.taxMinor, o.currency)} />}
        <div className="flex justify-between border-t border-sf-border pt-2 text-base font-semibold text-sf-text">
          <dt>Total</dt>
          <dd className="tabular-nums" data-testid="order-total">{formatMinor(o.totalMinor, o.currency)}</dd>
        </div>
      </dl>

      <h2 className="mt-8 font-sf-display text-xl text-sf-text">Delivery</h2>
      <address className="mt-2 text-sm not-italic text-sf-text">
        {o.contactName}<br />
        {a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />
        {a.city}{a.state ? `, ${a.state}` : ""} {a.postalCode}<br />
        {a.country}
      </address>

      {o.timeline.length > 0 && (
        <>
          <h2 className="mt-8 font-sf-display text-xl text-sf-text">History</h2>
          <ol className="mt-3 flex flex-col gap-1 text-sm text-sf-text" data-testid="order-timeline">
            {o.timeline.map((t, i) => (
              <li key={i}>
                <span className="tabular-nums text-sf-muted">{formatDateTime(t.at)}</span>{" "}
                {t.status ? STATUS_TEXT[t.status] ?? t.status : t.paymentStatus ? PAYMENT_TEXT[t.paymentStatus] ?? t.paymentStatus : "Order placed"}
              </li>
            ))}
          </ol>
        </>
      )}

      <p className="mt-8 rounded-sf border border-sf-border px-4 py-3 text-sm text-sf-muted" data-testid="no-messages-note">
        Keep your order number. This store does not send email or WhatsApp confirmations from here yet; you can come back to this page any time
        with your order number and the email or phone you used.
      </p>
      <div className="mt-6"><SfButtonLink href={ctx.href("/shop")} variant="outline">Continue shopping</SfButtonLink></div>
    </section>
  );
}

/** Headline wording comes from persisted state only; nothing is called "paid" unless it is. */
export function headlineFor(o: Pick<BuyerOrderDto, "status" | "paymentMethod" | "paymentStatus">): { title: string; body: string } {
  if (o.status === "cancelled") {
    return { title: "This order was cancelled", body: o.paymentStatus === "failed" ? "The online payment failed, so the order was cancelled." : "The items were returned to the store's stock." };
  }
  if (o.paymentMethod === "online") {
    if (o.paymentStatus === "awaiting_payment") return { title: "Awaiting payment", body: "Your order is saved but it is not paid yet. It moves forward once the payment is confirmed." };
    if (o.paymentStatus === "paid" || o.paymentStatus === "refunded") return { title: "Payment confirmed", body: "Your payment was confirmed. The store will process your order." };
    if (o.paymentStatus === "failed") return { title: "Payment failed", body: "The payment did not go through." };
  }
  if (o.paymentMethod === "cod") {
    if (o.paymentStatus === "paid") return { title: "Cash received", body: "The store recorded the cash payment for this order." };
    return { title: "Order placed, pay on delivery", body: "You pay in cash when the order arrives. Nothing has been charged." };
  }
  return { title: "Order placed", body: "" };
}

function Meta({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div>
      <dt className="text-sf-muted">{label}</dt>
      <dd className="font-medium text-sf-text" data-testid={testId}>{value}</dd>
    </div>
  );
}
function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-sf-text">
      <dt className="text-sf-muted">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
