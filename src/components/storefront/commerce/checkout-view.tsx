"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { clearCart, getCheckoutKey, useCart, setCouponCode, useCouponCode, useHydrated } from "@/lib/cart-storage";
import { indiaStateName, indiaStates } from "@/lib/india-states";
import { formatMinor } from "@/lib/money";
import { countryOptions } from "@/lib/locale-options";
import { placeOrderAction } from "@/server/actions/checkout";
import { Icon, StatusGlyph } from "@/components/icons";
import { EmptyState, PageTitle, SfButtonLink, makeHref, sfPrimary, type SfClientContext } from "../parts";
import { noMethods } from "./cart-view";
import { CouponBox } from "./coupon-box";
import { SfField, SfInput, sfInput } from "./fields";
import { QuoteTotals } from "./money-summary";
import { ProductArt } from "../product-art";
import { useQuote } from "./use-quote";
import { focusFirstError } from "@/components/focus-first-error";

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
  const [method, setMethod] = useState<"cod" | "online">("cod"); // corrected below when the store does not take cash
  // Re-price a moment after the shopper stops typing the postal code, not on every key.
  useEffect(() => {
    const t = setTimeout(() => setPostalForQuote(postal.trim()), 450);
    return () => clearTimeout(t);
  }, [postal]);
  const { state, replace, refresh } = useQuote(ctx.slug, lines, {
    ...(coupon ? { couponCode: coupon } : {}),
    destination: { country, ...(country === "IN" && stateCode ? { stateCode } : {}), ...(postalForQuote ? { postalCode: postalForQuote } : {}) },
    ...(shippingChoice ? { shippingOptionId: shippingChoice } : {}),
    // Always the method shown as chosen: a cash-on-delivery fee must be in the first total the shopper sees.
    paymentMethod: method,
  });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<Fields>({});
  const submitting = useRef(false);
  const pageRef = useRef<HTMLElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  // The button is always in reach on a phone, so the reason it refused must come into view too.
  useEffect(() => {
    if (Object.keys(errors).length > 0) focusFirstError(pageRef.current);
  }, [errors]);
  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView({ block: "center" });
  }, [notice]);
  /** Which steps look complete, only to tick their number. The server alone decides whether an order is valid. */
  const [filled, setFilled] = useState({ details: false, address: false });
  const trackFilled = useCallback((form: HTMLFormElement | null) => {
    if (!form) return;
    const fd = new FormData(form);
    const has = (k: string) => String(fd.get(k) ?? "").trim() !== "";
    const next = { details: has("name") && (has("email") || has("phone")), address: has("line1") && has("city") && has("postalCode") && (!fd.has("stateCode") || has("stateCode")) };
    setFilled((prev) => (prev.details === next.details && prev.address === next.address ? prev : next));
  }, []);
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

  if (!hydrated) return <div role="status" className="flex flex-col gap-4"><span className="sr-only">Loading checkout…</span><div className="h-10 w-40 animate-pulse rounded-sf bg-sf-surface" /><div className="h-56 animate-pulse rounded-sf bg-sf-surface" /></div>;
  if (lines.length === 0 && !done) {
    return (
      <EmptyState as="h1" testId="checkout-empty" scene="cart" title="Nothing to check out" body="Your cart is empty." action={<SfButtonLink href={ctx.href("/shop")} className="!rounded-full">Continue shopping</SfButtonLink>} />
    );
  }
  const quote = state.status === "ready" || state.status === "loading" || state.status === "error" ? state.quote : null;
  if (!quote) {
    return state.status === "error" ? (
      <div role="alert" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sf-text" data-testid="checkout-error">
        <p>{state.message}</p>
        {state.code !== "unavailable" && <button type="button" onClick={refresh} className="mt-2 inline-flex min-h-11 items-center font-medium underline">Try again</button>}
      </div>
    ) : (
      <div className="h-40 animate-pulse rounded-sf bg-sf-surface motion-reduce:animate-none" role="status" aria-label="Checking your cart" />
    );
  }

  const methods = quote.paymentMethods;
  const chosen = methods[method] ? method : methods.cod ? "cod" : methods.online ? "online" : "";
  if (chosen && chosen !== method) setMethod(chosen);
  const ship = quote.shipping;
  // Collecting it from the store: no address is asked for, sent or stored.
  // The shopper's click shows at once; the new total follows from the server. Pickup counts only when it was clicked.
  const offered = ship.options.some((o) => o.id === shippingChoice);
  const selectedId = offered ? shippingChoice : (ship.options.find((o) => o.id === ship.selectedId && o.kind !== "pickup") ?? ship.options.find((o) => o.kind !== "pickup"))?.id ?? null;
  // Collecting it from the store: no address is asked for, sent or stored.
  const collecting = ship.options.find((o) => o.id === selectedId)?.kind === "pickup";
  const undeliverable = ship.status === "undeliverable";
  const quoting = state.status === "loading";
  const blocked = noMethods(quote) || !quote.orderable || ship.status !== "ok" || Boolean(coupon && !quote.coupon && quote.couponError)
    // A new delivery choice or postal code is priced first, so the order never goes in with the old one.
    || (state.status !== "error" && (selectedId !== ship.selectedId || (!collecting && postal.trim() !== postalForQuote)));
  const badCoupon = Boolean(coupon && !quote.coupon && quote.couponError);
  /** Said right above the button: a grey button without a reason looks broken. */
  const why = noMethods(quote) ? null : !quote.orderable ? "Some items in your cart cannot be ordered as they are. Fix your cart to continue." : badCoupon ? `The code ${coupon} was not applied: ${quote.couponError}` : undeliverable ? (ship.options.length > 0 ? "We do not deliver to this address yet. You can collect the order from the store instead." : "We do not deliver to this address yet.") : ship.status === "address_needed" ? "Enter your address to see the delivery charge." : null;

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
        ...(collecting ? {} : { shippingAddress: {
          line1: s("line1"),
          line2: opt("line2"),
          city: s("city"),
          state: country === "IN" ? (indiaStateName(stateCode) ?? undefined) : opt("state"),
          ...(country === "IN" && stateCode ? { stateCode } : {}),
          postalCode: s("postalCode"),
          country,
        } }),
        paymentMethod: chosen,
        ...(quote.coupon ? { couponCode: quote.coupon.code } : {}),
        ...(selectedId ? { shippingOptionId: selectedId } : {}),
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
        // The method they chose is gone: fall back and price the address on the page.
        if (shippingChoice && !res.quote.shipping.options.some((o) => o.id === shippingChoice)) setShippingChoice("");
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
    <section ref={pageRef} aria-labelledby="checkout-title" data-testid="checkout-page">
      <PageTitle id="checkout-title">Checkout</PageTitle>
      <div className="mt-5 grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <form ref={trackFilled} onSubmit={onSubmit} onInput={(ev) => trackFilled(ev.currentTarget)} onChange={(ev) => trackFilled(ev.currentTarget)} noValidate className="flex min-w-0 flex-col gap-4 sm:gap-5" aria-describedby={message ? "checkout-message" : undefined}>
          {notice && (
            <div ref={noticeRef} role="alert" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="checkout-notice">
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

          <fieldset className="rounded-[calc(var(--sf-radius)*1.2)] border border-sf-border bg-sf-bg p-4 sm:p-6 min-w-0 grid gap-4 sm:grid-cols-2">
            <StepLegend n={1} done={filled.details}>Your details</StepLegend>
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
              <input type="checkbox" name="marketingConsent" className="mt-0.5 size-5 shrink-0 accent-[var(--sf-primary)]" />
              <span>Send me news and offers from {ctx.storeName}. Optional. (Not required to order.)</span>
            </label>
          </fieldset>

          {collecting && (
            <fieldset className="rounded-[calc(var(--sf-radius)*1.2)] border border-sf-border bg-sf-bg p-4 sm:p-6 min-w-0 flex flex-col items-start gap-3" data-testid="pickup-note">
              <StepLegend n={2} done>Collect from the store</StepLegend>
              <p className="text-sm text-sf-text">You collect this order from {ctx.storeName}, so no address is needed.</p>
              <button type="button" onClick={() => setShippingChoice("")} className="inline-flex min-h-11 items-center text-sm font-medium underline text-sf-text">Have it delivered instead</button>
            </fieldset>
          )}
          {/* Hidden, not removed: what was typed is still there if the shopper switches back to delivery. */}
          <fieldset key={addressId} hidden={collecting} className="rounded-[calc(var(--sf-radius)*1.2)] border border-sf-border bg-sf-bg p-4 sm:p-6 min-w-0 grid gap-4 sm:grid-cols-2">
            <StepLegend n={2} done={filled.address}>Shipping address</StepLegend>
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

          <fieldset className="rounded-[calc(var(--sf-radius)*1.2)] border border-sf-border bg-sf-bg p-4 sm:p-6 min-w-0 flex flex-col gap-3" data-testid="delivery-methods">
            <StepLegend n={3} done={ship.status === "ok"}>Delivery</StepLegend>
            {undeliverable ? (
              <p role="alert" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="undeliverable-note">
                We do not deliver to this address yet. Check the country, state and postal code, or contact {ctx.storeName}.
              </p>
            ) : ship.status === "address_needed" ? (
              <p className="text-sm text-sf-muted">Enter your address to see delivery options.</p>
            ) : null}
            {ship.options.map((o) => (
                <PayOption
                  key={o.id}
                  id={`ship-${o.id}`}
                  group="shippingOption"
                  checked={selectedId === o.id}
                  onSelect={() => setShippingChoice(o.id)}
                  title={`${o.name} · ${o.priceMinor === 0 ? "No charge" : formatMinor(o.priceMinor, quote.currency)}`}
                  body={[o.etaText, o.kind === "pickup" ? "Collect it from the store." : null, o.codFeeMinor > 0 ? `Cash on delivery adds ${formatMinor(o.codFeeMinor, quote.currency)}.` : null].filter(Boolean).join(" ")}
                />
            ))}
          </fieldset>

          <fieldset className="rounded-[calc(var(--sf-radius)*1.2)] border border-sf-border bg-sf-bg p-4 sm:p-6 min-w-0 flex flex-col gap-3">
            <StepLegend n={4} done={chosen !== ""}>Payment</StepLegend>
            {methods.cod && (
              <PayOption id="pay-cod" checked={chosen === "cod"} onSelect={() => setMethod("cod")} title={collecting ? "Pay at the store" : "Cash on delivery"} body={collecting ? "Pay when you collect your order. Nothing is charged now." : "Pay when your order arrives. Nothing is charged now."} />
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

          <div className="z-20 max-lg:sticky max-lg:bottom-0 max-lg:-mx-4 max-lg:rounded-t-[1.5rem] max-lg:bg-sf-bg max-lg:px-4 max-lg:pb-[calc(.75rem+env(safe-area-inset-bottom))] max-lg:pt-3 max-lg:shadow-[0_-14px_28px_-18px_rgb(0_0_0/.35)]">
            {message && (
              <p id="checkout-message" role="alert" className="mb-3 animate-rise-in rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm font-medium text-sf-text" data-testid="checkout-message">
                {message}
              </p>
            )}
            {state.status === "error" && (
              <div role="alert" className="mb-3 flex flex-wrap items-center gap-x-3 rounded-sf border border-sf-border bg-sf-surface px-4 py-2 text-sm text-sf-text" data-testid="checkout-price-error">
                <span className="min-w-0 flex-1 py-1">{state.code === "network" ? "The total could not be updated. Check your connection." : state.message}</span>
                <button type="button" onClick={refresh} className="min-h-11 font-medium underline">Try again</button>
              </div>
            )}
            {why && !busy && (
              <div className="mb-3 flex flex-wrap items-center gap-x-3 rounded-sf border border-sf-border bg-sf-surface px-4 py-2 text-sm text-sf-text" data-testid="checkout-blocked">
                <span className="min-w-0 flex-1 py-1">{why}</span>
                {badCoupon && quote.orderable && <button type="button" onClick={() => setCouponCode(ctx.slug, null)} className="min-h-11 font-medium underline">Remove code</button>}
              </div>
            )}
            <button
              type="submit"
              // Not disabled while the total refreshes (a click in that half second would do nothing): the
              // server prices the order again and answers with the new total if it differs.
              disabled={busy || blocked || !chosen}
              aria-disabled={busy || blocked || !chosen}
              data-testid="place-order"
              className={`${sfPrimary} !min-h-14 w-full !text-base shadow-e2 disabled:cursor-not-allowed disabled:opacity-40`}
            >
              {busy && <StatusGlyph icon="spinner" />}
              {busy ? "Placing your order…" : chosen === "online" ? `Place order, pay ${formatMinor(quote.totalMinor, quote.currency)} online` : `Place order for ${formatMinor(quote.totalMinor, quote.currency)}`}
            </button>
            <p className="mt-2 text-center text-xs text-sf-muted">The total is calculated again by the store when you place the order.</p>
          </div>
        </form>

        <aside className="min-w-0 rounded-[calc(var(--sf-radius)*1.2)] bg-sf-surface p-5 lg:sticky lg:top-24" aria-labelledby="co-summary">
          <h2 id="co-summary" className="font-sf-display text-xl text-sf-text">Order summary</h2>
          <ul className="mt-4 flex flex-col gap-3 text-sm" data-testid="checkout-lines">
            {quote.lines.map((l) => (
              <li key={l.variantId} className="flex items-center justify-between gap-3 text-sf-text">
                <span className="size-11 shrink-0 overflow-hidden rounded-[38%]" aria-hidden="true"><ProductArt name={l.productName ?? "?"} /></span>
                <span className="min-w-0 flex-1 break-words">
                  {l.productName ?? "Item no longer available"}
                  {l.variantTitle && l.variantTitle.toLowerCase() !== "default" ? ` (${l.variantTitle})` : ""} × {l.quantity}
                  {l.problem && <span className="block text-sf-muted">{l.problem.message}</span>}
                </span>
                {l.lineTotalMinor !== null && <span className="shrink-0 tabular-nums">{formatMinor(l.lineTotalMinor, quote.currency)}</span>}
              </li>
            ))}
          </ul>
          <div className={`mt-4 border-t border-sf-border pt-4 transition-opacity duration-200 ${quoting ? "opacity-55" : ""}`} aria-live="polite">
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

/** Numbered step title; the number turns into a tick once the step looks filled in. */
function StepLegend({ n, done, children }: { n: number; done: boolean; children: string }) {
  return (
    <legend className="float-left mb-1 flex w-full items-center gap-3 font-sf-display text-xl text-sf-text sm:col-span-2">
      <span key={String(done)} aria-hidden="true" className={`inline-flex size-9 shrink-0 animate-pop items-center justify-center rounded-full font-sf-body text-base font-bold ${done ? "bg-sf-primary text-sf-on-primary" : "bg-[color-mix(in_oklab,var(--sf-accent)_38%,var(--sf-bg))] text-sf-text"}`}>
        {done ? <Icon name="check" size="sm" /> : n}
      </span>
      {children}
    </legend>
  );
}

function PayOption({ id, checked, onSelect, title, body, group = "paymentMethod" }: { id: string; checked: boolean; onSelect: () => void; title: string; body: string; group?: string }) {
  return (
    <label htmlFor={id} className="flex min-h-14 cursor-pointer items-start gap-3 rounded-sf border-2 border-sf-border bg-sf-bg p-4 transition-[transform,background-color,border-color] duration-200 ease-spring active:scale-[.98] has-[:checked]:border-sf-primary has-[:checked]:bg-sf-surface motion-reduce:transform-none">
      <input id={id} type="radio" name={group} checked={checked} onChange={onSelect} className="mt-0.5 size-5 shrink-0 accent-[var(--sf-primary)]" />
      <span>
        <span className="block text-base font-semibold leading-snug text-sf-text">{title}</span>
        {body && <span className="block text-sm text-sf-muted">{body}</span>}
      </span>
    </label>
  );
}
