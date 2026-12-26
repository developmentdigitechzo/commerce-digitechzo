"use client";

import Link from "@/components/link";
import { useId, useRef, useState, type MouseEvent } from "react";
import { Icon } from "@/components/icons";
import { MAX_CART_QUANTITY, addToCart, removeFromCart, setCartQuantity, useCart } from "@/lib/cart-storage";
import { formatMinor } from "@/lib/money";
import type { QuickBuy } from "../parts";
import { flyToCart } from "./fly";

type Option = QuickBuy["options"][number];
const cap = (o: Option) => Math.max(1, Math.min(o.left ?? MAX_CART_QUANTITY, MAX_CART_QUANTITY));

const pill = "inline-flex h-12 items-center justify-center rounded-full border-2 border-sf-primary shadow-e2 transition-transform duration-200 ease-spring active:scale-90 motion-reduce:transition-none";

/**
 * "Add" on a product card. One sellable option: it goes straight into the cart and the button becomes a stepper.
 * Several options: a sheet asks which one, nothing is ever guessed. Uses the same browser cart as the product page.
 */
export function QuickAdd({ slug, name, quick, currency, productHref }: { slug: string; name: string; quick: QuickBuy; currency: string; productHref: string }) {
  const { lines } = useCart(slug);
  const [note, setNote] = useState<string | null>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const inCart = quick.options.reduce((n, o) => n + (lines.find((l) => l.variantId === o.id)?.quantity ?? 0), 0);

  if (quick.more)
    return (
      <Link href={productHref} className={`${pill} bg-sf-bg px-4 text-sm font-semibold text-sf-primary`} aria-label={`Choose an option of ${name}`}>
        Options
      </Link>
    );

  const only = quick.options.length === 1 ? quick.options[0]! : null;
  if (only)
    return (
      <>
        <Stepper slug={slug} option={only} name={name} onNote={setNote} />
        <Note text={note} />
      </>
    );

  return (
    <>
      <button type="button" onClick={() => sheet.current?.showModal()} aria-haspopup="dialog" aria-label={`Choose an option of ${name}${inCart ? `, ${inCart} in cart` : ""}`} data-testid="quick-options" className={`${pill} gap-1.5 bg-sf-bg px-3.5 text-sm font-semibold text-sf-primary`}>
        {inCart > 0 && <span key={inCart} className="on-primary inline-flex min-w-5 animate-pop items-center justify-center rounded-full bg-sf-primary px-1.5 text-xs text-sf-on-primary tabular-nums">{inCart}</span>}
        Options
        <Icon name="expand" size="sm" />
      </button>
      <dialog
        ref={sheet}
        aria-labelledby={titleId}
        data-testid="option-sheet"
        onClick={(e) => e.target === e.currentTarget && sheet.current?.close()}
        className="m-0 mt-auto max-h-[80dvh] w-full max-w-none translate-y-full overflow-visible rounded-t-[1.75rem] bg-sf-bg p-0 text-left text-sf-text shadow-e4 transition-[translate,opacity] duration-300 ease-standard open:translate-y-0 starting:open:translate-y-full sm:m-auto sm:max-w-md sm:rounded-[1.75rem] sm:starting:open:translate-y-10"
      >
        <div className="flex max-h-[80dvh] flex-col px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3">
          <span className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-sf-border sm:hidden" aria-hidden="true" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-sf-muted">Pick your favourite</p>
              <h2 id={titleId} className="break-words font-sf-display text-xl leading-tight">{name}</h2>
            </div>
            <button type="button" onClick={() => sheet.current?.close()} aria-label="Close" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-sf-surface transition-transform active:scale-90">
              <Icon name="close" size="md" />
            </button>
          </div>
          <ul className="mt-4 flex flex-col gap-2 overflow-y-auto stagger">
            {quick.options.map((o) => (
              <li key={o.id} className="flex min-h-16 items-center justify-between gap-3 rounded-sf border border-sf-border bg-sf-surface py-2 pl-4 pr-2">
                <span className="min-w-0">
                  <span className="block break-words font-medium">{o.title}</span>
                  <span className="text-sm tabular-nums text-sf-muted">
                    {formatMinor(o.priceMinor, currency)}
                    {o.left ? ` · Only ${o.left} left` : ""}
                  </span>
                </span>
                {o.soldOut ? <span className="px-3 text-sm text-sf-muted">Sold out</span> : <Stepper slug={slug} option={o} name={`${name}, ${o.title}`} onNote={setNote} />}
              </li>
            ))}
          </ul>
          <div aria-live="polite" className="min-h-5 pt-2 text-sm">{note}</div>
          <button type="button" onClick={() => sheet.current?.close()} className="on-primary mt-1 inline-flex min-h-12 items-center justify-center rounded-sf bg-sf-primary font-semibold text-sf-on-primary transition-transform active:scale-[.98]">
            Done
          </button>
        </div>
      </dialog>
    </>
  );
}

function Note({ text }: { text: string | null }) {
  return (
    <span aria-live="polite">
      {text && <span className="absolute bottom-full right-0 mb-2 block w-44 animate-pop rounded-sf bg-sf-text px-3 py-2 text-left text-xs text-sf-bg shadow-e3">{text}</span>}
    </span>
  );
}

function Stepper({ slug, option, name, onNote }: { slug: string; option: Option; name: string; onNote: (t: string | null) => void }) {
  const { lines } = useCart(slug);
  const qty = lines.find((l) => l.variantId === option.id)?.quantity ?? 0;
  const max = cap(option);
  const group = useRef<HTMLSpanElement>(null);
  // "Add" and the stepper trade places under the finger: the second tap of a double tap must do nothing.
  const swappedAt = useRef(-1000);
  // Keyboard presses (detail 0) are deliberate and always count.
  const tooSoon = (e: MouseEvent) => e.detail > 0 && e.timeStamp - swappedAt.current < 400;

  const add = (e: MouseEvent<HTMLButtonElement>) => {
    if (tooSoon(e)) return;
    if (qty === 0) swappedAt.current = e.timeStamp;
    const el = e.currentTarget;
    const r = addToCart(slug, option.id, 1);
    onNote(r.ok ? null : r.message);
    if (r.ok) flyToCart(el);
    // The button that was tapped is replaced by the stepper: keep keyboard users in the same place.
    if (r.ok && qty === 0) requestAnimationFrame(() => group.current?.querySelector<HTMLButtonElement>("[data-plus]")?.focus({ preventScroll: true }));
  };
  const minus = (e: MouseEvent<HTMLButtonElement>) => {
    if (tooSoon(e)) return;
    onNote(null);
    if (qty > 1) return setCartQuantity(slug, option.id, qty - 1);
    swappedAt.current = e.timeStamp;
    removeFromCart(slug, option.id);
    requestAnimationFrame(() => group.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true }));
  };

  return (
    <span ref={group} className="inline-flex shrink-0">
      {qty === 0 ? (
        <button type="button" onClick={add} data-testid="quick-add" aria-label={`Add ${name} to the cart`} className={`${pill} gap-1 bg-sf-bg pl-3 pr-4 text-sm font-bold text-sf-primary hover:bg-sf-primary hover:text-sf-on-primary`}>
          <Icon name="add" size="sm" /> Add
        </button>
      ) : (
        <span role="group" aria-label={`${name}: quantity in cart`} data-testid="quick-stepper" className={`${pill} on-primary animate-pop bg-sf-primary text-sf-on-primary active:scale-100`}>
          <button type="button" onClick={minus} aria-label={qty > 1 ? `One less ${name}` : `Remove ${name}`} className="inline-flex h-full w-11 rounded-full items-center justify-center text-xl leading-none transition-transform focus-visible:[outline-offset:-4px] active:scale-75">−</button>
          <span key={qty} aria-live="polite" className="min-w-5 animate-pop text-center text-sm font-bold tabular-nums">{qty}</span>
          <button
            type="button"
            data-plus
            onClick={(e) => (qty >= max && !tooSoon(e) ? onNote(option.left ? `That is all the store has: ${option.left}.` : `The most you can buy is ${max}.`) : add(e))}
            aria-label={`One more ${name}`}
            className="inline-flex h-full w-11 rounded-full items-center justify-center text-xl leading-none transition-transform focus-visible:[outline-offset:-4px] active:scale-75"
          >
            +
          </button>
        </span>
      )}
    </span>
  );
}
