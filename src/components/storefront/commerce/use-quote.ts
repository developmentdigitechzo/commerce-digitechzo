"use client";

import { useEffect, useState } from "react";
import type { CartLine } from "@/lib/cart-storage";
import { quoteCartAction, type PublicResult } from "@/server/actions/checkout";
import type { Quote } from "@/server/modules/order-quote";

export type QuoteState =
  | { status: "empty" }
  | { status: "loading"; quote: Quote | null }
  | { status: "ready"; quote: Quote }
  | { status: "error"; message: string; code: string; quote: Quote | null };

/**
 * Asks the server to price the cart whenever the lines change and whenever the tab becomes visible
 * again. Prices, stock problems and payment methods are ONLY ever taken from the answer.
 */
export interface QuoteRequestOptions {
  couponCode?: string;
  destination?: { country: string; stateCode?: string; postalCode?: string };
  shippingOptionId?: string;
  paymentMethod?: "cod" | "online";
  contact?: { email?: string; phone?: string };
}

export function useQuote(slug: string, lines: CartLine[], options: QuoteRequestOptions = {}): { state: QuoteState; refresh: () => void; replace: (q: Quote) => void } {
  const key = JSON.stringify({ lines, options });
  const [nonce, setNonce] = useState(0);
  const [answer, setAnswer] = useState<{ key: string; res: PublicResult<Quote> } | null>(null);
  const [lastQuote, setLastQuote] = useState<Quote | null>(null);
  const current = `${key}#${nonce}`;
  const empty = lines.length === 0;

  useEffect(() => {
    if (empty) return;
    let cancelled = false;
    const req = JSON.parse(key) as { lines: CartLine[]; options: QuoteRequestOptions };
    void quoteCartAction({ slug, lines: req.lines, ...req.options }).then((res) => {
      if (cancelled) return; // a newer request superseded this one
      setAnswer({ key: current, res });
      if (res.ok) setLastQuote(res.data);
    }).catch(() => {
      if (!cancelled) setAnswer({ key: current, res: { ok: false, code: "network", message: "We could not reach the store to check your cart. Your items are safe. Check your connection and try again." } });
    });
    return () => {
      cancelled = true;
    };
  }, [slug, key, current, empty]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setNonce((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  let state: QuoteState;
  if (empty) state = { status: "empty" };
  else if (answer && answer.key === current) {
    state = answer.res.ok
      ? { status: "ready", quote: answer.res.data }
      : { status: "error", message: answer.res.message, code: answer.res.code, quote: lastQuote };
  } else state = { status: "loading", quote: lastQuote };

  return {
    state,
    refresh: () => setNonce((n) => n + 1),
    replace: (q) => {
      setAnswer({ key: current, res: { ok: true, data: q } });
      setLastQuote(q);
    },
  };
}
