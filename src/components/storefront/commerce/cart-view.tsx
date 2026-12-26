"use client";

import Link from "@/components/link";
import { Icon } from "@/components/icons";
import { useEffect, useState } from "react";
import { removeFromCart, setCartQuantity, useCart, useCouponCode, useHydrated, MAX_CART_QUANTITY } from "@/lib/cart-storage";
import { formatMinor } from "@/lib/money";
import type { Quote, QuoteLine } from "@/server/modules/order-quote";
import { EmptyState, PageTitle, PlaceholderTile, SfButtonLink, SfImage, makeHref, type SfClientContext, type SfImageData } from "../parts";
import { cartImagesAction } from "@/server/actions/studio";
import { CouponBox } from "./coupon-box";
import { QuoteTotals } from "./money-summary";
import { useQuote } from "./use-quote";

const round = "inline-flex size-11 items-center justify-center rounded-full text-xl leading-none text-sf-primary transition-transform duration-200 ease-spring hover:bg-sf-bg active:scale-75 disabled:opacity-35 motion-reduce:transform-none";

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
        <PageTitle id="cart-title">Your cart</PageTitle>
        <div className="mt-6 h-24 animate-pulse rounded-sf bg-sf-surface motion-reduce:animate-none" role="status" aria-label="Loading your cart" />
      </section>
    );
  }
  if (lines.length === 0) {
    return (
      <EmptyState
        as="h1"
        testId="cart-empty"
        scene="cart"
        title="Your cart is empty"
        body="Add something from the shop and it will appear here."
        action={<SfButtonLink href={ctx.href("/shop")} className="!rounded-full">Continue shopping</SfButtonLink>}
      />
    );
  }

  const quote = state.status === "ready" || state.status === "loading" || state.status === "error" ? state.quote : null;
  const busy = state.status === "loading";
  // Quantities answer the tap at once; every amount of money waits for the server.
  const wanted = new Map(lines.map((l) => [l.variantId, l.quantity]));

  return (
    <section aria-labelledby="cart-title" data-testid="cart-page" aria-busy={busy}>
      <PageTitle id="cart-title">Your cart</PageTitle>
      {state.status === "error" && (
        <div role="alert" className="mt-4 rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="cart-error">
          <p>{state.message}</p>
          {state.code !== "unavailable" && (
            <button type="button" onClick={refresh} className="mt-2 inline-flex min-h-11 items-center font-medium underline">Try again</button>
          )}
        </div>
      )}
      {!quote ? state.status !== "error" && (
        <div className="mt-6 flex flex-col gap-3" role="status" aria-label="Checking your cart">
          {lines.map((l) => (
            <div key={l.variantId} className="h-24 animate-pulse rounded-sf bg-sf-surface motion-reduce:animate-none" />
          ))}
        </div>
      ) : (
        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
          <ul className="stagger flex flex-col gap-3" data-testid="cart-lines">
            {quote.lines.filter((l) => wanted.has(l.variantId)).map((l) => (
              <CartLineRow key={l.variantId} slug={ctx.slug} line={l} quantity={wanted.get(l.variantId)!} currency={quote.currency} image={images[l.variantId]} />
            ))}
          </ul>
          <aside className="rounded-[calc(var(--sf-radius)*1.2)] bg-sf-surface p-5 lg:sticky lg:top-24" aria-labelledby="summary-title">
            <h2 id="summary-title" className="font-sf-display text-xl text-sf-text">Order summary</h2>
            <div className={`mt-4 transition-opacity duration-200 ${busy ? "opacity-55" : ""}`} aria-live="polite">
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
                <SfButtonLink href={ctx.href("/checkout")} className="group w-full !min-h-14 !text-base shadow-e2">
                  <span data-testid="go-checkout">Checkout</span> <Icon name="next" size="sm" className="transition-transform duration-200 ease-spring group-hover:translate-x-1" />
                </SfButtonLink>
              ) : (
                <span className="on-primary inline-flex min-h-14 w-full cursor-not-allowed items-center justify-center rounded-sf bg-sf-primary px-5 text-base font-semibold text-sf-on-primary opacity-40" aria-disabled="true">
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

function CartLineRow({ slug, line, quantity, currency, image }: { slug: string; line: QuoteLine; quantity: number; currency: string; image?: SfImageData }) {
  const [leaving, setLeaving] = useState(false);
  const gone = line.problem?.code === "unavailable";
  const name = line.productName ?? "Item no longer available";
  const variant = line.variantTitle && line.variantTitle.toLowerCase() !== "default" ? line.variantTitle : null;
  const options = Object.entries(line.optionValues);
  const cap = Math.min(line.available ?? MAX_CART_QUANTITY, MAX_CART_QUANTITY);
  const settling = quantity !== line.quantity;
  // The row folds away first, then leaves the cart. The timer is the source of truth, not the animation.
  const remove = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(() => removeFromCart(slug, line.variantId), 220);
  };
  return (
    <li className={`grid transition-[grid-template-rows,opacity,translate] duration-200 ease-standard motion-reduce:transition-none ${leaving ? "translate-x-8 grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"}`} data-testid="cart-line">
      <div className="min-h-0 overflow-hidden">
        <div className="flex gap-3 rounded-sf border border-sf-border bg-sf-bg p-2.5 sm:gap-4 sm:p-3">
          <div className="w-16 shrink-0 min-[380px]:w-20 sm:w-28">{image && !gone ? <SfImage image={image} sizes="7rem" /> : <PlaceholderTile name={name} />}</div>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 break-words pt-1 font-semibold leading-snug text-sf-text" data-testid="line-name">{name}</p>
              <button type="button" onClick={remove} data-testid="remove-line" aria-label={`Remove ${name} from cart`} className="-mr-1 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-sf-muted transition-transform duration-200 ease-spring hover:bg-sf-surface hover:text-sf-text active:scale-75">
                <Icon name="close" size="sm" />
              </button>
            </div>
            {(variant || options.length > 0) && (
              <p className="text-sm text-sf-muted">{[variant, ...options.map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(" · ")}</p>
            )}
            {line.unitPriceMinor !== null && <p className="text-sm text-sf-muted tabular-nums">{formatMinor(line.unitPriceMinor, currency)} each</p>}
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
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
              {!gone ? (
                <div className="inline-flex items-center rounded-full bg-sf-surface" role="group" aria-label={`Quantity for ${name}`}>
                  <button type="button" className={round} aria-label={`Decrease quantity of ${name}`} disabled={quantity <= 1} onClick={() => setCartQuantity(slug, line.variantId, quantity - 1)}>−</button>
                  <span className="inline-flex min-w-7 items-center justify-center text-base font-bold tabular-nums text-sf-text" data-testid="line-qty" aria-live="polite"><span key={quantity} className="inline-block animate-pop">{quantity}</span></span>
                  <button type="button" className={round} aria-label={`Increase quantity of ${name}`} disabled={quantity >= cap} onClick={() => setCartQuantity(slug, line.variantId, quantity + 1)}>+</button>
                </div>
              ) : <span />}
              {line.lineTotalMinor !== null && (
                <span className={`pr-1 text-lg font-bold tabular-nums text-sf-text transition-opacity duration-200 ${settling ? "opacity-40" : ""}`} data-testid="line-total">
                  <span key={line.lineTotalMinor} className="inline-block animate-fade-in">{formatMinor(line.lineTotalMinor, currency)}</span>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}
