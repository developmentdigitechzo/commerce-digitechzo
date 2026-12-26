"use client";

import Link from "@/components/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { useCart, type CartLine } from "@/lib/cart-storage";
import { formatMinor } from "@/lib/money";
import { useQuote } from "./use-quote";

/**
 * Sticky cart bar on browsing pages. The count comes from the browser cart; the amount is the subtotal the
 * server quoted for exactly these lines, so while a new quote is on its way only the count is shown.
 */
export function CartBar({ slug, href, aboveTabs }: { slug: string; href: string; aboveTabs: boolean }) {
  const { lines, count } = useCart(slug);
  const settled = useSettled(lines);
  const { state } = useQuote(slug, settled);
  if (count === 0) return null;
  const fresh = state.status === "ready" && settled === lines ? state.quote : null;
  return (
    <>
      <div className="h-20 bg-sf-surface md:hidden" aria-hidden="true" />
      <div className={`pointer-events-none fixed inset-x-3 z-40 animate-rise-in sm:inset-x-6 md:left-auto ${aboveTabs ? "bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-6" : "bottom-[calc(.75rem+env(safe-area-inset-bottom))] md:bottom-6"}`}>
        <Link
          href={href}
          data-testid="cart-bar"
          data-cart-target
          aria-label={`View cart, ${count} ${count === 1 ? "item" : "items"}`}
          className="on-primary pointer-events-auto mx-auto flex min-h-14 max-w-md items-center gap-3 rounded-full bg-sf-primary py-1.5 pl-2 pr-2 text-sf-on-primary shadow-e4 transition-transform duration-200 ease-spring active:scale-95 md:min-w-72"
        >
          <span key={count} className="inline-flex size-11 shrink-0 animate-pop items-center justify-center rounded-full bg-sf-accent text-base font-bold tabular-nums text-sf-text">{count}</span>
          <span className="min-w-0 flex-1 text-left leading-tight">
            <span className="block text-xs opacity-85">{count === 1 ? "item in your bag" : "items in your bag"}</span>
            <span key={fresh?.subtotalMinor ?? "wait"} className="block animate-fade-in text-base font-bold tabular-nums">{fresh ? formatMinor(fresh.subtotalMinor, fresh.currency) : state.status === "error" ? "Ready to check" : "Adding up…"}</span>
          </span>
          <span className="inline-flex h-11 items-center gap-1 rounded-full bg-sf-on-primary pl-4 pr-3 text-sm font-bold text-sf-primary">
            View cart <Icon name="next" size="sm" />
          </span>
        </Link>
      </div>
    </>
  );
}

/** Lines once the shopper stops tapping, so five quick taps ask for one price. */
function useSettled(lines: CartLine[]): CartLine[] {
  const [settled, setSettled] = useState<CartLine[]>(lines);
  useEffect(() => {
    const t = setTimeout(() => setSettled(lines), 350);
    return () => clearTimeout(t);
  }, [lines]);
  return settled;
}
