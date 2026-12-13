"use client";

import Link from "next/link";
import { useState } from "react";
import { MAX_CART_QUANTITY, addToCart } from "@/lib/cart-storage";

const note = "rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text";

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
    <div className="flex flex-col gap-3" data-testid="buy-area">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="sf-qty" className="text-sm font-medium text-sf-text">Quantity</label>
          <select
            id="sf-qty"
            value={qty}
            onChange={(e) => {
              setQty(Number(e.target.value));
              setMessage(null);
            }}
            className="h-11 w-24 rounded-sf border border-sf-border bg-sf-bg px-3 text-sm text-sf-text"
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
          onClick={() => {
            const r = addToCart(slug, variantId, qty);
            if (!r.ok) setMessage({ tone: "warn", text: r.message });
            else setMessage({ tone: "ok", text: r.capped ? `Your cart now holds the most you can buy of this item (${r.quantity}).` : `Added to your cart (${r.quantity} in cart).` });
          }}
          className="on-primary inline-flex min-h-11 flex-1 items-center justify-center rounded-sf bg-sf-primary px-6 text-sm font-medium tracking-wide text-sf-on-primary hover:opacity-90 sm:flex-none"
        >
          Add to cart
        </button>
      </div>
      <div aria-live="polite" className="min-h-5 text-sm" data-testid="add-message">
        {message && (
          <p className={message.tone === "ok" ? "text-sf-text" : "text-sf-accent-text"}>
            {message.text}{" "}
            {message.tone === "ok" && (
              <Link href={cartHref} className="font-medium underline" data-testid="view-cart-link">
                View cart
              </Link>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
