"use client";

import Link from "@/components/link";
import { useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { MAX_CART_QUANTITY, addToCart } from "@/lib/cart-storage";
import { sfPrimary } from "../parts";
import { flyToCart } from "./fly";

const note = "rounded-sf bg-sf-surface px-5 py-4 text-sm text-sf-text";

/**
 * Buy area. It only offers "Add to cart" when the server says the store is open, a payment method is
 * on, and the selected option can be bought. Otherwise it says why, plainly. Quantity is capped by the
 * limited stock the storefront reports (the server re-checks everything at the cart and at checkout).
 */
export function AddToCart({
  slug,
  cartHref,
  variantId,
  soldOut,
  left,
  mode,
}: {
  slug: string;
  cartHref: string;
  variantId: string;
  soldOut: boolean;
  left?: number;
  /** "open": taking orders; "no_payment": store open but no payment method on; "preview": merchant preview. */
  mode: "open" | "no_payment" | "preview";
}) {
  const max = Math.max(1, Math.min(left ?? MAX_CART_QUANTITY, MAX_CART_QUANTITY));
  const [qty, setQty] = useState(1);
  /** Counts successful adds: replays the tick on the button. */
  const [added, setAdded] = useState(0);
  const addedAt = useRef(-1000);
  const [message, setMessage] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  if (mode === "preview") {
    return (
      <div className={note} data-testid="buy-area">
        <p className="font-medium">Preview</p>
        <p className="mt-0.5 text-sf-muted">Ordering is switched off in the preview. Shoppers can order once the store is published.</p>
      </div>
    );
  }
  if (mode === "no_payment") {
    return (
      <div className={note} data-testid="buy-area">
        <p className="font-medium">Ordering is not available yet</p>
        <p className="mt-0.5 text-sf-muted">This store has not turned on a way to pay, so it cannot take orders online right now.</p>
      </div>
    );
  }
  if (soldOut) {
    return (
      <div className={note} data-testid="buy-area">
        <p className="font-medium">Sold out</p>
        <p className="mt-0.5 text-sf-muted">This option cannot be ordered right now. Try another option.</p>
      </div>
    );
  }

  return (
    <div
      className="z-20 flex flex-col gap-2 max-md:sticky max-md:bottom-[calc(4rem+env(safe-area-inset-bottom))] max-md:-mx-4 max-md:rounded-t-[1.5rem] max-md:bg-sf-bg max-md:px-4 max-md:pb-3 max-md:pt-3 max-md:shadow-[0_-14px_28px_-18px_rgb(0_0_0/.35)]"
      data-testid="buy-area"
    >
      <div className="flex items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="sf-qty" className="text-xs font-semibold text-sf-muted">Quantity</label>
          <select
            id="sf-qty"
            value={qty}
            onChange={(e) => {
              setQty(Number(e.target.value));
              setMessage(null);
            }}
            className="h-14 w-20 rounded-sf border-2 border-sf-border bg-sf-bg px-3 text-base font-bold text-sf-text"
            data-testid="qty-select"
          >
            {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
        <button
          type="button"
          data-testid="add-to-cart"
          onClick={(e) => {
            // The second tap of a double tap is not a second order. Keyboard presses (detail 0) always count.
            if (e.detail > 0 && e.timeStamp - addedAt.current < 500) return;
            addedAt.current = e.timeStamp;
            const r = addToCart(slug, variantId, qty);
            if (!r.ok) setMessage({ tone: "warn", text: r.message });
            else {
              setAdded((n) => n + 1);
              flyToCart(e.currentTarget);
              setMessage({ tone: "ok", text: r.capped ? `Your cart now holds the most you can buy of this item (${r.quantity}).` : `Added to your cart (${r.quantity} in cart).` });
            }
          }}
          className={`${sfPrimary} !min-h-14 flex-1 !text-base shadow-e2`}
        >
          <span key={added} aria-hidden="true" className={`inline-flex size-7 items-center justify-center rounded-full ${added ? "animate-pop bg-sf-accent text-sf-text" : ""}`}>
            <Icon name={added ? "check" : "cart"} size="md" />
          </span>
          Add to cart
        </button>
      </div>
      <div aria-live="polite" className="text-sm md:min-h-6" data-testid="add-message">
        {message && (
          <p className={`animate-rise-in ${message.tone === "ok" ? "text-sf-text" : "text-sf-accent-text"}`}>
            {message.text}{" "}
            {message.tone === "ok" && (
              <Link href={cartHref} className="inline-flex min-h-11 items-center font-bold text-sf-primary underline" data-testid="view-cart-link">
                View cart
              </Link>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
