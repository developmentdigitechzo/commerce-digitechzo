"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { useHydrated } from "@/lib/cart-storage";
import { lookupOrderAction, lookupOrderByTokenAction, simulateTestPaymentAction, type BuyerOrderDto } from "@/server/actions/checkout";
import { Icon } from "@/components/icons";
import { PageTitle, SfButtonLink, makeHref, sfOutline, sfPrimary, type SfClientContext } from "../parts";
import { ProductArt } from "../product-art";
import { EmptyScene, PlacedMark } from "../scenes";
import { PICKUP_STATUS_TEXT } from "@/lib/pickup-words";
import { OrderJourney } from "./journey";
import { SfField, SfInput } from "./fields";
import { BuyerReturns } from "./order-returns";

const LOST = "We could not reach the store. Check your connection and try again.";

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

export function OrderView({ ctx: base, orderNumber, token, signedIn = false, timezone = null }: { ctx: SfClientContext; orderNumber: string; token: string; signedIn?: boolean; timezone?: string | null }) {
  const ctx = { ...base, href: makeHref(base.basePath) };
  const hydrated = useHydrated();
  const [loaded, setLoaded] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  // How the page was reached decides how it refreshes: private link (token) or the limited fallback form.
  const [fallback, setFallback] = useState<{ orderNumber: string; proof: string } | null>(null);

  const [lost, setLost] = useState(false);

  /** A dropped connection keeps the order that is already on screen; only a first load falls back to the form. */
  const onLost = useCallback(() => {
    setLost(true);
    setLoaded((v) => (v?.kind === "order" ? v : { kind: "ask", message: LOST }));
  }, []);

  const readToken = useCallback(async () => {
    setLost(false);
    try {
      const res = await lookupOrderByTokenAction({ slug: base.slug, token });
      setLoaded(res.ok ? { kind: "order", order: res.data } : { kind: "ask", message: res.message });
    } catch {
      onLost();
    }
  }, [base.slug, token, onLost]);

  const readFallback = useCallback(
    async (n: string, proof: string) => {
      setLost(false);
      try {
        const res = await lookupOrderAction({ slug: base.slug, orderNumber: n, proof });
        if (res.ok) setFallback({ orderNumber: n, proof });
        setLoaded(res.ok ? { kind: "order", order: res.data } : { kind: "ask", message: res.message });
      } catch {
        onLost();
      }
    },
    [base.slug, onLost],
  );

  // The private link works on refresh and in any browser: the token in the address is the whole proof.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void lookupOrderByTokenAction({ slug: base.slug, token }).then((res) => {
      if (cancelled) return;
      setLoaded(res.ok ? { kind: "order", order: res.data } : { kind: "ask", message: res.message });
    }).catch(() => {
      if (!cancelled) onLost();
    });
    return () => {
      cancelled = true;
    };
  }, [base.slug, token, onLost]);

  async function onLookup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    await readFallback(String(fd.get("orderNumber") ?? ""), String(fd.get("proof") ?? "").trim().toLowerCase());
    setBusy(false);
  }

  const view: View = loaded ?? (token || !hydrated ? { kind: "loading" } : { kind: "ask" });

  if (view.kind === "loading") {
    return <div className="mx-auto h-72 max-w-3xl animate-pulse rounded-[calc(var(--sf-radius)*1.5)] bg-sf-surface motion-reduce:animate-none" role="status" aria-label="Loading your order" data-testid="order-loading" />;
  }
  if (view.kind === "ask") {
    return (
      <section className="mx-auto max-w-md" aria-labelledby="order-lookup-title" data-testid="order-lookup">
        <EmptyScene kind="orders" className="mx-auto mb-4 h-36 w-52" />
        <PageTitle id="order-lookup-title">Find your order</PageTitle>
        <p className="mt-2 text-sm text-sf-muted">
          Your private order link is the best way back to your order. If you lost it, enter your order number and the email or phone number you used at checkout. This shows the status only, not your address.
        </p>
        {view.message && <p role="alert" className="mt-4 rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="lookup-error">{view.message}</p>}
        {token && lost && (
          <button type="button" onClick={() => void readToken()} className={`${sfOutline} mt-3`}>
            Try again
          </button>
        )}
        <form onSubmit={onLookup} className="mt-6 flex flex-col gap-4" noValidate>
          <SfField label="Order number" name="orderNumber">
            <SfInput name="orderNumber" inputMode="numeric" maxLength={12} defaultValue={orderNumber} required />
          </SfField>
          <SfField label="Email or phone used at checkout" name="proof">
            <SfInput name="proof" maxLength={254} required autoComplete="email" />
          </SfField>
          <button type="submit" disabled={busy} className={`${sfPrimary} disabled:opacity-50`}>
            {busy ? "Looking…" : "Find order"}
          </button>
        </form>
      </section>
    );
  }

  const o = view.order;
  const headline = headlineFor(o, timezone);
  const a = o.shippingAddress;
  const pickup = o.shippingMethod?.kind === "pickup";
  const statusText = pickup ? { ...STATUS_TEXT, ...PICKUP_STATUS_TEXT } : STATUS_TEXT;
  // Party only for an order that stands: never for one that is cancelled, failed or still waiting for its payment.
  const happy = o.status !== "cancelled" && o.paymentStatus !== "awaiting_payment" && o.paymentStatus !== "failed";
  return (
    <section aria-labelledby="order-title" className="mx-auto max-w-3xl" data-testid="order-page">
      <div className="relative overflow-hidden rounded-[calc(var(--sf-radius)*1.5)] bg-[linear-gradient(160deg,var(--sf-surface),color-mix(in_oklab,var(--sf-accent)_26%,var(--sf-bg)))] p-5 sm:p-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-sf-accent-text">Order</p>
            <h1 id="order-title" className="font-sf-display text-4xl leading-none text-sf-text sm:text-5xl" data-testid="order-number">#{o.orderNumber}</h1>
          </div>
          {happy ? <PlacedMark className="-mr-1 -mt-2 h-24 w-28 shrink-0" /> : <EmptyScene kind="orders" className="-mr-2 -mt-1 h-20 w-28 shrink-0" />}
        </div>
        <div className="mt-4" role="status" data-testid="order-headline">
        <p className="font-sf-display text-2xl leading-tight text-sf-text" data-testid="order-headline-title">{headline.title}</p>
        <p className="mt-1.5 max-w-prose text-sm text-sf-text sm:text-base">{headline.body}</p>
        {o.testPaymentAvailable && token && (
          <div className="mt-4 border-t border-sf-border pt-4">
            <p className="text-sm text-sf-muted">Development only: this store uses a test payment provider. No real money moves.</p>
            <button
              type="button"
              disabled={busy}
              data-testid="simulate-payment"
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await simulateTestPaymentAction({ slug: ctx.slug, token });
                  if (res.ok) setLoaded({ kind: "order", order: res.data });
                  else setLoaded({ kind: "ask", message: res.message });
                } catch {
                  onLost();
                }
                setBusy(false);
              }}
              className={`${sfOutline} mt-2 disabled:opacity-50`}
            >
              Simulate test payment
            </button>
          </div>
        )}
        <button type="button" onClick={() => void (token ? readToken() : fallback ? readFallback(fallback.orderNumber, fallback.proof) : Promise.resolve())} className="group mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-sf-bg px-4 text-sm font-semibold text-sf-text transition-transform duration-200 ease-spring active:scale-95">
          <Icon name="retry" size="sm" className="transition-transform duration-500 ease-standard group-hover:rotate-180" /> Refresh status
        </button>
        {lost && <p role="alert" className="mt-2 text-sm text-sf-text">{LOST}</p>}
        </div>
        {o.status !== "cancelled" && <div className="mt-6 rounded-sf bg-sf-bg px-1 pb-4 pt-3 sm:px-4"><OrderJourney status={o.status} testId="order-journey" pickup={pickup} /></div>}
      </div>

      <dl className="stagger mt-5 grid gap-2 text-sm sm:grid-cols-3 sm:gap-3">
        <Meta label="Order status" value={statusText[o.status] ?? o.status} testId="order-status" />
        <Meta label="Payment" value={`${o.paymentMethod === "cod" ? (pickup ? "Pay at the store" : "Cash on delivery") : "Online"}: ${(pickup && o.paymentStatus === "pay_on_delivery" ? "nothing paid yet" : PAYMENT_TEXT[o.paymentStatus]) ?? o.paymentStatus}`} testId="order-payment" />
        <Meta label="Placed" value={formatDateTime(o.placedAt, timezone)} />
      </dl>

      <h2 className="mt-8 font-sf-display text-xl text-sf-text">Items</h2>
      <ul className="mt-3 flex flex-col gap-3" data-testid="order-items">
        {o.items.map((i, idx) => (
          <li key={idx} className="flex items-center justify-between gap-3 text-sm text-sf-text sm:text-base">
            <span className="size-12 shrink-0 overflow-hidden rounded-[38%]" aria-hidden="true"><ProductArt name={i.productName} /></span>
            <span className="min-w-0 flex-1 break-words">
              {i.productName}
              {i.variantTitle && i.variantTitle.toLowerCase() !== "default" ? ` (${i.variantTitle})` : ""} × {i.quantity}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{formatMinor(i.lineTotalMinor, o.currency)}</span>
          </li>
        ))}
      </ul>
      <dl className="ml-auto mt-4 flex max-w-xs flex-col gap-2 text-sm">
        <Line label="Subtotal" value={formatMinor(o.subtotalMinor, o.currency)} />
        {o.discountMinor > 0 && <Line label={o.discountCode ? `Discount (${o.discountCode})` : "Discount"} value={`− ${formatMinor(o.discountMinor, o.currency)}`} testId="order-discount" />}
        <Line
          label={o.shippingMethod ? `Shipping (${o.shippingMethod.name})` : "Shipping"}
          value={o.shippingMinor - o.codFeeMinor === 0 ? "No charge" : formatMinor(o.shippingMinor - o.codFeeMinor, o.currency)}
          testId="order-shipping"
        />
        {o.codFeeMinor > 0 && <Line label="Cash on delivery fee" value={formatMinor(o.codFeeMinor, o.currency)} />}
        {o.taxLines.map((t) => (
          <Line
            key={`${t.label}-${t.ratePpm}`}
            label={`${t.label} ${Number((t.ratePpm / 10_000).toFixed(3))}%${o.taxInclusive ? " (included)" : ""}`}
            value={formatMinor(t.amountMinor, o.currency)}
            testId="order-tax"
          />
        ))}
        <div className="flex justify-between border-t-2 border-dashed border-sf-border pt-3 text-lg font-bold text-sf-text">
          <dt>Total</dt>
          <dd className="tabular-nums" data-testid="order-total">{formatMinor(o.totalMinor, o.currency)}</dd>
        </div>
        {o.refundedMinor > 0 && (
          <Line label="Refund recorded by the store" value={formatMinor(o.refundedMinor, o.currency)} testId="order-refunded" />
        )}
      </dl>
      {o.refundedMinor > 0 && (
        <p className="mt-2 text-right text-xs text-sf-muted">The store recorded this refund. The money is sent by the store itself, outside this page.</p>
      )}
      {token && (
        <p className="mt-3 text-right text-sm">
          <a href={ctx.href(`/invoice/${token}`)} className="inline-flex min-h-11 items-center underline text-sf-text" data-testid="invoice-link">
            {o.invoiceNumber ? `View invoice #${o.invoiceNumber}` : "View order summary"}
          </a>
        </p>
      )}

      <h2 className="mt-8 font-sf-display text-xl text-sf-text">{pickup ? "Pickup" : "Delivery"}</h2>
      {pickup ? (
        <p className="mt-2 whitespace-pre-line text-sm text-sf-text [overflow-wrap:anywhere]" data-testid="order-pickup">
          {`You collect this order from ${ctx.storeName}.`}{o.shippingMethod?.etaText ? `\n${o.shippingMethod.etaText}` : ""}
        </p>
      ) : a ? (
        <address className="mt-2 [overflow-wrap:anywhere] text-sm not-italic text-sf-text">
          {o.contactName}<br />
          {a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />
          {a.city}{a.state ? `, ${a.state}` : ""} {a.postalCode}<br />
          {a.country}
        </address>
      ) : (
        <p className="mt-2 text-sm text-sf-muted" data-testid="delivery-hidden">For your privacy, the delivery address is only shown on your private order link.</p>
      )}

      {!pickup && o.shippingMethod?.etaText && o.status !== "delivered" && o.status !== "cancelled" && (
        <p className="mt-2 text-sm text-sf-muted">Estimate given by the store: {o.shippingMethod.etaText}</p>
      )}
      {o.tracking && (
        <div className="mt-3 rounded-sf bg-sf-surface px-5 py-4 text-sm text-sf-text" data-testid="order-tracking">
          <p className="font-medium">Tracking</p>
          <p>
            {[o.tracking.carrier, o.tracking.number].filter(Boolean).join(" · ") || "The store added a tracking link."}
          </p>
          {o.tracking.url && (
            <a href={o.tracking.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center underline" data-testid="tracking-link">
              Track this parcel on the carrier&apos;s site
            </a>
          )}
        </div>
      )}

      <BuyerReturns
        slug={ctx.slug}
        token={token}
        order={o}
        timezone={timezone}
        onUpdated={(next) => setLoaded({ kind: "order", order: next })}
      />

      {o.timeline.length > 0 && (
        <>
          <h2 className="mt-8 font-sf-display text-xl text-sf-text">History</h2>
          <ol className="ml-1.5 mt-4 flex flex-col gap-4 border-l-2 border-dashed border-sf-border text-sm text-sf-text" data-testid="order-timeline">
            {o.timeline.map((t, i) => (
              <li key={i} className="relative pl-5">
                <span aria-hidden="true" className={`absolute -left-[7px] top-1 size-3 rounded-full ring-4 ring-sf-bg ${i === o.timeline.length - 1 ? "bg-sf-primary" : "bg-sf-accent"}`} />
                <span className="block text-xs tabular-nums text-sf-muted">{formatDateTime(t.at, timezone)}</span>{" "}
                {t.status ? statusText[t.status] ?? t.status : t.paymentStatus ? PAYMENT_TEXT[t.paymentStatus] ?? t.paymentStatus : "Order placed"}
              </li>
            ))}
          </ol>
        </>
      )}

      <p className="mt-8 rounded-sf border border-sf-border px-4 py-3 text-sm text-sf-muted" data-testid="no-messages-note">
        Save this page&apos;s address: it is your private link to this order, and anyone who has it can see the order. This store does not send email or WhatsApp
        confirmations from here yet. If you lose the link you can find the order status again with your order number and the email or phone you used.
      </p>
      <div className="mt-4 rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="order-account-note">
        {signedIn ? (
          <>This order is in your account. <a href={ctx.href("/account/orders")} className="inline-flex min-h-11 items-center font-medium underline">See all your orders</a></>
        ) : (
          <>
            Want every order in one place? <a href={ctx.href("/account/signup")} className="inline-flex min-h-11 items-center font-medium underline">Create an account</a> with the email you used here.
            Your earlier orders appear in it once you confirm that email.
          </>
        )}
      </div>
      <div className="mt-6"><SfButtonLink href={ctx.href("/shop")} variant="outline">Continue shopping</SfButtonLink></div>
    </section>
  );
}

/** Headline wording comes from persisted state only; nothing is called "paid" unless it is. */
export function headlineFor(o: Pick<BuyerOrderDto, "status" | "paymentMethod" | "paymentStatus"> & Partial<Pick<BuyerOrderDto, "shippingMethod" | "attention" | "paymentExpired" | "paymentDeadline">>, timezone: string | null = null): { title: string; body: string } {
  if (o.status === "cancelled") {
    if (o.attention === "paid_after_expiry") {
      return {
        title: "Payment arrived after the order was cancelled",
        body: "The payment window had closed, so this order stays cancelled. The store has been flagged to refund you or contact you. Please contact the store if you do not hear back.",
      };
    }
    if (o.attention === "paid_after_cancel") {
      return { title: "This order was cancelled and a payment arrived", body: "The store has been flagged to refund you or contact you. Please contact the store if you do not hear back." };
    }
    if (o.paymentExpired) {
      return { title: "This order expired", body: "The payment was not received in time, so the order was cancelled and the items went back to the store's stock. You can place a new order." };
    }
    return { title: "This order was cancelled", body: o.paymentStatus === "failed" ? "The online payment failed, so the order was cancelled." : "The items were returned to the store's stock." };
  }
  if (o.paymentStatus === "refunded") {
    return { title: "Refund recorded", body: "The store recorded a refund for this order. The store sends the money itself; contact the store if it has not reached you." };
  }
  if (o.paymentMethod === "online") {
    if (o.paymentStatus === "awaiting_payment") {
      const by = o.paymentDeadline ? ` Unpaid orders are cancelled automatically after ${formatDateTime(o.paymentDeadline, timezone)}.` : "";
      return { title: "Awaiting payment", body: `Your order is saved but it is not paid yet. It moves forward once the payment is confirmed.${by}` };
    }
    if (o.paymentStatus === "paid" && o.status === "delivered") return o.shippingMethod?.kind === "pickup" ? { title: "Order collected", body: "Your payment was confirmed and the store marked this order as collected." } : { title: "Order delivered", body: "Your payment was confirmed and the store marked this order as delivered." };
    if (o.paymentStatus === "paid") return { title: "Payment confirmed", body: "Your payment was confirmed. The store will process your order." };
    if (o.paymentStatus === "failed") return { title: "Payment failed", body: "The payment did not go through." };
  }
  if (o.paymentMethod === "cod") {
    if (o.paymentStatus === "paid") return { title: "Cash received", body: "The store recorded the cash payment for this order." };
    if (o.shippingMethod?.kind === "pickup") {
      if (o.status === "delivered") return { title: "Order collected", body: "The store marked this order as collected. It has not recorded your payment yet." };
      if (o.status === "shipped") return { title: "Ready to collect", body: "You pay at the store when you collect it. Nothing has been charged." };
      return { title: "Order placed, pay at the store", body: "You pay when you collect the order. Nothing has been charged." };
    }
    if (o.status === "delivered") return { title: "Order delivered", body: "The store marked this order as delivered. It has not recorded your cash payment yet." };
    return { title: "Order placed, pay on delivery", body: "You pay in cash when the order arrives. Nothing has been charged." };
  }
  return { title: "Order placed", body: "" };
}

function Meta({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="rounded-sf bg-sf-surface px-4 py-3">
      <dt className="text-xs text-sf-muted">{label}</dt>
      <dd className="font-semibold text-sf-text" data-testid={testId}>{value}</dd>
    </div>
  );
}
function Line({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex justify-between gap-4 text-sf-text" data-testid={testId}>
      <dt className="text-sf-muted">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
