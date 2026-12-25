"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { removeFromCart, setCartQuantity, useCart, useCouponCode, useHydrated, MAX_CART_QUANTITY } from "@/lib/cart-storage";
import { formatMinor } from "@/lib/money";
import type { Quote, QuoteLine } from "@/server/modules/order-quote";
import { PlaceholderTile, SfButtonLink, SfImage, makeHref, type SfClientContext, type SfImageData } from "../parts";
import { cartImagesAction } from "@/server/actions/studio";
import { CouponBox } from "./coupon-box";
import { QuoteTotals } from "./money-summary";
import { useQuote } from "./use-quote";

const ghost = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-sf border border-sf-border px-3 text-sm text-sf-text hover:bg-sf-surface disabled:opacity-40";

export function noMethods(q: Quote) {
  return !q.paymentMethods.cod && !q.paymentMethods.online;
}

export function CartView({ ctx: base }: { ctx: SfClientContext }) {
  const ctx = { ...base, href: makeHref(base.basePath) };
  const { lines } = useCart(ctx.slug);
  const coupon = useCouponCode(ctx.slug);
  const { state, refresh } = useQuote(ctx.slug, lines, coupon ? { couponCode: coupon } : {});
  const images = useCartImages(ctx.slug, lines.map((l) => l.variantId));
  const hydrated = useHydrated();

  if (!hydrated) {
    return (
      <section aria-labelledby="cart-title" data-testid="cart-loading">
        <h1 id="cart-title" className="font-sf-display text-3xl text-sf-text sm:text-4xl">Your cart</h1>
        <div className="mt-6 h-24 animate-pulse rounded-sf bg-sf-surface motion-reduce:animate-none" role="status" aria-label="Loading your cart" />
      </section>
    );
  }
  if (lines.length === 0) {
    return (
      <section className="mx-auto max-w-xl py-8 text-center" data-testid="cart-empty">
        <h1 className="font-sf-display text-3xl text-sf-text">Your cart is empty</h1>
        <p className="mt-2 text-sf-muted">Add something from the shop and it will appear here.</p>
        <div className="mt-6 flex justify-center">
          <SfButtonLink href={ctx.href("/shop")}>Continue shopping</SfButtonLink>
        </div>
      </section>
    );
  }

  const quote = state.status === "ready" || state.status === "loading" || state.status === "error" ? state.quote : null;
  const busy = state.status === "loading";

  return (
    <section aria-labelledby="cart-title" data-testid="cart-page" aria-busy={busy}>
      <h1 id="cart-title" className="font-sf-display text-3xl text-sf-text sm:text-4xl">Your cart</h1>
      {state.status === "error" && (
        <div role="alert" className="mt-4 rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="cart-error">
          <p>{state.message}</p>
          {state.code !== "unavailable" && (
            <button type="button" onClick={refresh} className="mt-2 inline-flex min-h-11 items-center font-medium underline">Try again</button>
          )}
        </div>
      )}
      {!quote ? (
        <div className="mt-6 flex flex-col gap-3" role="status" aria-label="Checking your cart">
          {lines.map((l) => (
            <div key={l.variantId} className="h-24 animate-pulse rounded-sf bg-sf-surface motion-reduce:animate-none" />
          ))}
        </div>
      ) : (
        <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_22rem] lg:items-start">
          <ul className="flex flex-col divide-y divide-sf-border border-y border-sf-border" data-testid="cart-lines">
            {quote.lines.map((l) => (
              <CartLineRow key={l.variantId} slug={ctx.slug} line={l} currency={quote.currency} image={images[l.variantId]} />
            ))}
          </ul>
          <aside className="rounded-sf border border-sf-border bg-sf-surface p-5 lg:sticky lg:top-6" aria-labelledby="summary-title">
            <h2 id="summary-title" className="font-sf-display text-xl text-sf-text">Order summary</h2>
            <div className="mt-4" aria-live="polite">
              <QuoteTotals quote={quote} />
            </div>
            {busy && <p className="mt-2 text-xs text-sf-muted">Updating prices…</p>}
            <div className="mt-4">
              <CouponBox slug={ctx.slug} quote={quote} code={coupon} busy={busy} />
            </div>
            <div className="mt-5 flex flex-col gap-3">
              {noMethods(quote) ? (
                <p className="text-sm text-sf-text" data-testid="no-payment-note">
                  This store has not turned on a way to pay yet, so it cannot take orders right now.
                </p>
              ) : !quote.orderable ? (
                <p className="text-sm text-sf-text" data-testid="fix-items-note">Fix the items marked above to continue.</p>
              ) : null}
              {!noMethods(quote) && quote.orderable && !busy ? (
                <SfButtonLink href={ctx.href("/checkout")} className="w-full">
                  <span data-testid="go-checkout">Checkout</span>
                </SfButtonLink>
              ) : (
                <span className="on-primary inline-flex min-h-11 w-full cursor-not-allowed items-center justify-center rounded-sf bg-sf-primary px-5 text-sm font-medium text-sf-on-primary opacity-40" aria-disabled="true">
                  Checkout
                </span>
              )}
              <Link href={ctx.href("/shop")} className="inline-flex min-h-11 items-center justify-center text-sm text-sf-text underline">Continue shopping</Link>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}

/** Main photo per cart line. Purely decorative data: a failed or empty read leaves the placeholder tiles. */
function useCartImages(slug: string, variantIds: string[]): Record<string, SfImageData> {
  const key = [...variantIds].sort().join(",");
  const [images, setImages] = useState<Record<string, SfImageData>>({});
  useEffect(() => {
    if (!key) return;
    let live = true;
    cartImagesAction(slug, key.split(","))
      .then((r) => { if (live) setImages(r); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [slug, key]);
  return images;
}

function CartLineRow({ slug, line, currency, image }: { slug: string; line: QuoteLine; currency: string; image?: SfImageData }) {
  const gone = line.problem?.code === "unavailable";
  const name = line.productName ?? "Item no longer available";
  const variant = line.variantTitle && line.variantTitle.toLowerCase() !== "default" ? line.variantTitle : null;
  const options = Object.entries(line.optionValues);
  const cap = Math.min(line.available ?? MAX_CART_QUANTITY, MAX_CART_QUANTITY);
  return (
    <li className="grid grid-cols-[4.5rem_1fr] gap-x-4 gap-y-3 py-5 sm:grid-cols-[6rem_1fr_auto]" data-testid="cart-line">
      <div className="w-[4.5rem] sm:w-24">
        {image && !gone ? <SfImage image={image} sizes="6rem" /> : <PlaceholderTile name={name} />}
      </div>
      <div className="min-w-0">
        <p className="break-words font-medium text-sf-text" data-testid="line-name">{name}</p>
        {(variant || options.length > 0) && (
          <p className="text-sm text-sf-muted">{[variant, ...options.map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(" · ")}</p>
        )}
        {line.unitPriceMinor !== null && <p className="mt-1 text-sm text-sf-text tabular-nums">{formatMinor(line.unitPriceMinor, currency)} each</p>}
        {line.problem && (
          <p className="mt-2 text-sm font-medium text-sf-text" role="alert" data-testid="line-problem">
            <span aria-hidden="true">! </span>
            {line.problem.message}
            {line.problem.code === "insufficient_stock" && line.problem.available ? (
              <button type="button" onClick={() => setCartQuantity(slug, line.variantId, line.problem!.available!)} className="ml-2 inline-flex min-h-11 items-center underline" data-testid="reduce-qty">
                Reduce to {line.problem.available}
              </button>
            ) : null}
          </p>
        )}
      </div>
      <div className="col-span-2 flex items-center justify-between gap-4 sm:col-span-1 sm:flex-col sm:items-end sm:justify-start">
        {!gone && (
          <div className="inline-flex items-center gap-1" role="group" aria-label={`Quantity for ${name}`}>
            <button type="button" className={ghost} aria-label={`Decrease quantity of ${name}`} disabled={line.quantity <= 1} onClick={() => setCartQuantity(slug, line.variantId, line.quantity - 1)}>−</button>
            <span className="inline-flex min-h-11 min-w-10 items-center justify-center text-sm tabular-nums text-sf-text" data-testid="line-qty" aria-live="polite">{line.quantity}</span>
            <button type="button" className={ghost} aria-label={`Increase quantity of ${name}`} disabled={line.quantity >= cap} onClick={() => setCartQuantity(slug, line.variantId, line.quantity + 1)}>+</button>
          </div>
        )}
        <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1">
          {line.lineTotalMinor !== null && <span className="font-medium tabular-nums text-sf-text" data-testid="line-total">{formatMinor(line.lineTotalMinor, currency)}</span>}
          <button type="button" onClick={() => removeFromCart(slug, line.variantId)} className="inline-flex min-h-11 items-center text-sm text-sf-text underline" data-testid="remove-line" aria-label={`Remove ${name} from cart`}>
            Remove
          </button>
        </div>
      </div>
    </li>
  );
}
