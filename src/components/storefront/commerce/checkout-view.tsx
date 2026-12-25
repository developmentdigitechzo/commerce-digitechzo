"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { clearCart, getCheckoutKey, useCart, useCouponCode, useHydrated } from "@/lib/cart-storage";
import { indiaStateName, indiaStates } from "@/lib/india-states";
import { formatMinor } from "@/lib/money";
import { countryOptions } from "@/lib/locale-options";
import { placeOrderAction } from "@/server/actions/checkout";
import { SfButtonLink, makeHref, type SfClientContext } from "../parts";
import { noMethods } from "./cart-view";
import { CouponBox } from "./coupon-box";
import { SfField, SfInput, sfInput } from "./fields";
import { QuoteTotals } from "./money-summary";
import { useQuote } from "./use-quote";

type Fields = Record<string, string>;

export interface CheckoutPrefill {
  name: string;
  email: string;
  phone: string;
  addresses: { id: string; recipientName: string; line1: string; line2: string; city: string; state: string; postalCode: string; country: string; isDefault: boolean }[];
}

function stateCodeOf(state: string | null | undefined): string {
  const v = (state ?? "").trim().toLowerCase();
  if (!v) return "";
  return indiaStates.find((st) => st.code.toLowerCase() === v || st.name.toLowerCase() === v)?.code ?? "";
}

export function CheckoutView({ ctx: base, defaultCountry, onlineIsTest, prefill }: { ctx: SfClientContext; defaultCountry: string; onlineIsTest: boolean; prefill?: CheckoutPrefill }) {
  const ctx = { ...base, href: makeHref(base.basePath) };
  const router = useRouter();
  const { lines } = useCart(ctx.slug);
  const hydrated = useHydrated();
  const coupon = useCouponCode(ctx.slug);
  const saved = prefill?.addresses ?? [];
  const first = saved.find((a) => a.isDefault) ?? saved[0];
  const [country, setCountry] = useState(first?.country ?? defaultCountry);
  const [stateCode, setStateCode] = useState(() => stateCodeOf(first?.state));
  const [postal, setPostal] = useState(first?.postalCode ?? "");
  const [postalForQuote, setPostalForQuote] = useState((first?.postalCode ?? "").trim());
  const [shippingChoice, setShippingChoice] = useState("");
  const [method, setMethod] = useState<"cod" | "online" | "">("");
  // Re-price a moment after the shopper stops typing the postal code, not on every key.
  useEffect(() => {
    const t = setTimeout(() => setPostalForQuote(postal.trim()), 450);
    return () => clearTimeout(t);
  }, [postal]);
  const { state, replace, refresh } = useQuote(ctx.slug, lines, {
    ...(coupon ? { couponCode: coupon } : {}),
    destination: { country, ...(country === "IN" && stateCode ? { stateCode } : {}), ...(postalForQuote ? { postalCode: postalForQuote } : {}) },
    ...(shippingChoice ? { shippingOptionId: shippingChoice } : {}),
    ...(method ? { paymentMethod: method } : {}),
  });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<Fields>({});
  const submitting = useRef(false);
  // Saved addresses of a signed-in shopper only fill the form; every field stays editable.
  const [addressId, setAddressId] = useState<string>(() => (saved.find((a) => a.isDefault) ?? saved[0])?.id ?? "");
  const addr = saved.find((a) => a.id === addressId);
  // Choosing a saved address fills the controlled fields so shipping and tax are quoted for it.
  const chooseAddress = (id: string) => {
    setAddressId(id);
    const next = saved.find((a) => a.id === id);
    if (!next) return;
    setCountry(next.country ?? defaultCountry);
    setPostal(next.postalCode ?? "");
    setPostalForQuote((next.postalCode ?? "").trim());
    setStateCode(stateCodeOf(next.state));
    setShippingChoice("");
  };

  if (!hydrated) return <p role="status" className="text-sf-muted">Loading checkout…</p>;
  if (lines.length === 0 && !done) {
    return (
      <section className="mx-auto max-w-xl py-8 text-center" data-testid="checkout-empty">
        <h1 className="font-sf-display text-3xl text-sf-text">Nothing to check out</h1>
        <p className="mt-2 text-sf-muted">Your cart is empty.</p>
        <div className="mt-6 flex justify-center"><SfButtonLink href={ctx.href("/shop")}>Continue shopping</SfButtonLink></div>
      </section>
    );
  }
  const quote = state.status === "ready" || state.status === "loading" || state.status === "error" ? state.quote : null;
  if (!quote) {
    return state.status === "error" ? (
      <p role="alert" className="text-sf-text" data-testid="checkout-error">{state.message}</p>
    ) : (
      <div className="h-40 animate-pulse rounded-sf bg-sf-surface motion-reduce:animate-none" role="status" aria-label="Checking your cart" />
    );
  }

  const methods = quote.paymentMethods;
  const chosen = method && methods[method] ? method : methods.cod ? "cod" : methods.online ? "online" : "";
  const ship = quote.shipping;
  const undeliverable = ship.status === "undeliverable";
  const blocked = noMethods(quote) || !quote.orderable || ship.status !== "ok" || Boolean(coupon && !quote.coupon && quote.couponError);
  const quoting = state.status === "loading";

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current || !quote || blocked || !chosen) return;
    submitting.current = true;
    setBusy(true);
    setMessage(null);
    setNotice(null);
    setErrors({});
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => String(fd.get(k) ?? "").trim();
    const opt = (k: string) => (s(k) ? s(k) : undefined);
    try {
      const res = await placeOrderAction({
        slug: ctx.slug,
        idempotencyKey: getCheckoutKey(ctx.slug),
        lines,
        customer: { name: s("name"), email: opt("email"), phone: opt("phone"), marketingConsent: fd.get("marketingConsent") === "on" },
        shippingAddress: {
          line1: s("line1"),
          line2: opt("line2"),
          city: s("city"),
          state: country === "IN" ? (indiaStateName(stateCode) ?? undefined) : opt("state"),
          ...(country === "IN" && stateCode ? { stateCode } : {}),
          postalCode: s("postalCode"),
          country,
        },
        paymentMethod: chosen,
        ...(quote.coupon ? { couponCode: quote.coupon.code } : {}),
        ...(ship.selectedId ? { shippingOptionId: ship.selectedId } : {}),
        expectedTotalMinor: quote.totalMinor,
      });
      if (res.ok) {
        setDone(true);
        clearCart(ctx.slug);
        // The private order link: it survives refresh and can be bookmarked; nothing about the buyer is in the URL.
        router.push(ctx.href(res.data.accessToken ? `/order/${res.data.accessToken}` : `/order?n=${res.data.orderNumber}`));
        return; // stay "busy" while navigating
      }
      if (res.quote) {
        const old = quote.totalMinor;
        replace(res.quote);
        setNotice(
          res.quote.orderable
            ? `${res.message} The total is now ${formatMinor(res.quote.totalMinor, res.quote.currency)} (it was ${formatMinor(old, res.quote.currency)}). Nothing has been charged or ordered.`
            : `${res.message} Nothing has been charged or ordered.`,
        );
      } else {
        setMessage(res.message);
        if (res.fieldErrors) setErrors(res.fieldErrors);
        if (res.fieldErrors?.couponCode) refresh();
      }
    } catch {
      setMessage("We could not reach the store. Check your connection and try again. Your order was not placed unless you see a confirmation.");
    }
    submitting.current = false;
    setBusy(false);
  }

  const e = (k: string) => errors[k];
  return (
    <section aria-labelledby="checkout-title" data-testid="checkout-page">
      <h1 id="checkout-title" className="font-sf-display text-3xl text-sf-text sm:text-4xl">Checkout</h1>
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_22rem] lg:items-start">
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-8" aria-describedby={message ? "checkout-message" : undefined}>
          {notice && (
            <div role="alert" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="checkout-notice">
              {notice}{" "}
              <Link href={ctx.href("/cart")} className="font-medium underline">Review cart</Link>
            </div>
          )}
          {noMethods(quote) && (
            <p role="alert" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="no-payment-note">
              This store has not turned on a way to pay yet, so it cannot take orders right now.
            </p>
          )}
          {!quote.orderable && !noMethods(quote) && (
            <p role="alert" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text">
              Some items in your cart cannot be ordered as they are. <Link href={ctx.href("/cart")} className="font-medium underline">Fix your cart</Link> to continue.
            </p>
          )}

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 font-sf-display text-xl text-sf-text">Your details</legend>
            <div className="sm:col-span-2">
              <SfField label="Full name" name="name" error={e("customer.name")}>
                <SfInput name="name" autoComplete="name" maxLength={100} required defaultValue={prefill?.name} error={e("customer.name")} />
              </SfField>
            </div>
            <SfField label="Email" name="email" error={e("customer.email")} hint="Used to find your order. Email or phone is required.">
              <SfInput name="email" type="email" autoComplete="email" maxLength={254} defaultValue={prefill?.email} error={e("customer.email")} hint="Used to find your order. Email or phone is required." />
            </SfField>
            <SfField label="Phone" name="phone" error={e("customer.phone")}>
              <SfInput name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={40} defaultValue={prefill?.phone} error={e("customer.phone")} />
            </SfField>
            <label className="flex min-h-11 items-start gap-3 text-sm text-sf-text sm:col-span-2">
              <input type="checkbox" name="marketingConsent" className="mt-1 h-5 w-5 shrink-0" />
              <span>Send me news and offers from {ctx.storeName}. Optional. (Not required to order.)</span>
            </label>
          </fieldset>

          <fieldset key={addressId} className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 font-sf-display text-xl text-sf-text">Shipping address</legend>
            {saved.length > 0 && (
              <div className="sm:col-span-2">
                <SfField label="Use a saved address" name="savedAddress">
                  <select id="savedAddress" value={addressId} onChange={(ev) => chooseAddress(ev.target.value)} className={sfInput} data-testid="saved-address">
                    {saved.map((a) => (
                      <option key={a.id} value={a.id}>{a.recipientName}, {a.line1}, {a.city}{a.isDefault ? " (default)" : ""}</option>
                    ))}
                    <option value="">Enter a different address</option>
                  </select>
                </SfField>
              </div>
            )}
            <div className="sm:col-span-2">
              <SfField label="Address line 1" name="line1" error={e("shippingAddress.line1")}>
                <SfInput name="line1" autoComplete="address-line1" maxLength={200} required defaultValue={addr?.line1} error={e("shippingAddress.line1")} />
              </SfField>
            </div>
            <div className="sm:col-span-2">
              <SfField label="Address line 2 (optional)" name="line2" error={e("shippingAddress.line2")}>
                <SfInput name="line2" autoComplete="address-line2" maxLength={200} defaultValue={addr?.line2} error={e("shippingAddress.line2")} />
              </SfField>
            </div>
            <SfField label="City" name="city" error={e("shippingAddress.city")}>
              <SfInput name="city" autoComplete="address-level2" maxLength={100} required defaultValue={addr?.city} error={e("shippingAddress.city")} />
            </SfField>
            {country === "IN" ? (
              <SfField label="State" name="stateCode" error={e("shippingAddress.state")}>
                <select
                  id="stateCode"
                  name="stateCode"
                  value={stateCode}
                  onChange={(ev) => {
                    setStateCode(ev.target.value);
                    setShippingChoice("");
                  }}
                  autoComplete="address-level1"
                  aria-invalid={e("shippingAddress.state") ? true : undefined}
                  className={sfInput}
                  data-testid="state-select"
                >
                  <option value="">Choose a state</option>
                  {indiaStates.map((st) => (
                    <option key={st.code} value={st.code}>{st.name}</option>
                  ))}
                </select>
              </SfField>
            ) : (
              <SfField label="State / region (optional)" name="state" error={e("shippingAddress.state")}>
                <SfInput name="state" autoComplete="address-level1" maxLength={100} defaultValue={addr?.state} error={e("shippingAddress.state")} />
              </SfField>
            )}
            <SfField label="Postal code" name="postalCode" error={e("shippingAddress.postalCode")}>
              <SfInput
                name="postalCode"
                autoComplete="postal-code"
                maxLength={20}
                required
                value={postal}
                onChange={(ev) => {
                  setPostal(ev.target.value);
                  setShippingChoice("");
                }}
                onBlur={() => setPostalForQuote(postal.trim())}
                error={e("shippingAddress.postalCode")}
              />
            </SfField>
            <SfField label="Country" name="country" error={e("shippingAddress.country")}>
              <select
                id="country"
                name="country"
                value={country}
                onChange={(ev) => {
                  setCountry(ev.target.value);
                  setStateCode("");
                  setShippingChoice("");
                }}
                autoComplete="country"
                className={sfInput}
              >
                {countryOptions.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </select>
            </SfField>
          </fieldset>

          <fieldset className="flex flex-col gap-3" data-testid="delivery-methods">
            <legend className="mb-1 font-sf-display text-xl text-sf-text">Delivery</legend>
            {undeliverable ? (
              <p role="alert" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="undeliverable-note">
                We do not deliver to this address yet. Check the country, state and postal code, or contact {ctx.storeName}.
              </p>
            ) : ship.status === "address_needed" ? (
              <p className="text-sm text-sf-muted">Enter your address to see delivery options.</p>
            ) : (
              ship.options.map((o) => (
                <PayOption
                  key={o.id}
                  id={`ship-${o.id}`}
                  group="shippingOption"
                  checked={ship.selectedId === o.id}
                  onSelect={() => setShippingChoice(o.id)}
                  title={`${o.name} · ${o.priceMinor === 0 ? "No charge" : formatMinor(o.priceMinor, quote.currency)}`}
                  body={[o.etaText, o.kind === "pickup" ? "Collect it from the store." : null, o.codFeeMinor > 0 ? `Cash on delivery adds ${formatMinor(o.codFeeMinor, quote.currency)}.` : null].filter(Boolean).join(" ")}
                />
              ))
            )}
          </fieldset>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 font-sf-display text-xl text-sf-text">Payment</legend>
            {methods.cod && (
              <PayOption id="pay-cod" checked={chosen === "cod"} onSelect={() => setMethod("cod")} title="Cash on delivery" body="Pay when your order arrives. Nothing is charged now." />
            )}
            {methods.online && (
              <PayOption
                id="pay-online"
                checked={chosen === "online"}
                onSelect={() => setMethod("online")}
                title={onlineIsTest ? "Pay online (test provider)" : "Pay online"}
                body={onlineIsTest ? "Development only: no real money moves. The order stays unpaid until the test payment is confirmed." : "Your order stays unpaid until the payment is confirmed."}
              />
            )}
            {!methods.cod && !methods.online && <p className="text-sm text-sf-muted">No payment method is available.</p>}
            {e("paymentMethod") && <p role="alert" className="text-xs font-medium text-sf-text">! {e("paymentMethod")}</p>}
          </fieldset>

          {message && (
            <p id="checkout-message" role="alert" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="checkout-message">
              {message}
            </p>
          )}
          <div>
            <button
              type="submit"
              // Not disabled while the total refreshes (a click in that half second would do nothing): the
              // server prices the order again and answers with the new total if it differs.
              disabled={busy || blocked || !chosen}
              aria-disabled={busy || blocked || !chosen}
              data-testid="place-order"
              className="on-primary inline-flex min-h-12 w-full items-center justify-center rounded-sf bg-sf-primary px-6 text-sm font-medium tracking-wide text-sf-on-primary hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
            >
              {busy ? "Placing your order…" : chosen === "online" ? `Place order, pay ${formatMinor(quote.totalMinor, quote.currency)} online` : `Place order for ${formatMinor(quote.totalMinor, quote.currency)}`}
            </button>
            <p className="mt-2 text-xs text-sf-muted">The total is calculated again by the store when you place the order.</p>
          </div>
        </form>

        <aside className="rounded-sf border border-sf-border bg-sf-surface p-5 lg:sticky lg:top-6" aria-labelledby="co-summary">
          <h2 id="co-summary" className="font-sf-display text-xl text-sf-text">Order summary</h2>
          <ul className="mt-4 flex flex-col gap-3 text-sm" data-testid="checkout-lines">
            {quote.lines.map((l) => (
              <li key={l.variantId} className="flex justify-between gap-3 text-sf-text">
                <span className="min-w-0 break-words">
                  {l.productName ?? "Item no longer available"}
                  {l.variantTitle && l.variantTitle.toLowerCase() !== "default" ? ` (${l.variantTitle})` : ""} × {l.quantity}
                  {l.problem && <span className="block text-sf-muted">{l.problem.message}</span>}
                </span>
                {l.lineTotalMinor !== null && <span className="shrink-0 tabular-nums">{formatMinor(l.lineTotalMinor, quote.currency)}</span>}
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-sf-border pt-4" aria-live="polite">
            <QuoteTotals quote={quote} />
          </div>
          <div className="mt-4">
            <CouponBox slug={ctx.slug} quote={quote} code={coupon} busy={quoting} />
          </div>
          <Link href={ctx.href("/cart")} className="mt-4 inline-flex min-h-11 items-center text-sm underline text-sf-text">Edit cart</Link>
        </aside>
      </div>
    </section>
  );
}

function PayOption({ id, checked, onSelect, title, body, group = "paymentMethod" }: { id: string; checked: boolean; onSelect: () => void; title: string; body: string; group?: string }) {
  return (
    <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-sf border border-sf-border bg-sf-bg p-4 has-[:checked]:border-sf-primary has-[:checked]:ring-1 has-[:checked]:ring-sf-primary">
      <input id={id} type="radio" name={group} checked={checked} onChange={onSelect} className="mt-1 h-5 w-5 shrink-0" />
      <span>
        <span className="block text-sm font-medium text-sf-text">{title}</span>
        {body && <span className="block text-sm text-sf-muted">{body}</span>}
      </span>
    </label>
  );
}
