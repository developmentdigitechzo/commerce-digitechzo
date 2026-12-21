"use client";

import { useState, type FormEvent } from "react";
import { setCouponCode } from "@/lib/cart-storage";
import type { Quote } from "@/server/modules/order-quote";
import { sfInput } from "./fields";

/**
 * Apply or remove a coupon. The browser only remembers the code; the server decides on every quote whether
 * it applies and what it is worth, and its reason is shown word for word when it does not.
 */
export function CouponBox({ slug, quote, code, busy }: { slug: string; quote: Quote; code: string | null; busy: boolean }) {
  const [draft, setDraft] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  function apply(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    const clean = draft.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(clean)) {
      setLocalError("Enter the code exactly as you received it (letters and numbers, no spaces).");
      return;
    }
    setLocalError(null);
    setCouponCode(slug, clean);
    setDraft("");
  }

  if (quote.coupon) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-sf border border-sf-border bg-sf-bg px-3 py-2 text-sm text-sf-text" data-testid="coupon-applied">
        <span>
          Code <strong>{quote.coupon.code}</strong> applied
        </span>
        <button type="button" onClick={() => setCouponCode(slug, null)} className="inline-flex min-h-11 items-center underline" data-testid="coupon-remove">
          Remove
        </button>
      </div>
    );
  }
  const error = localError ?? (code && !busy ? quote.couponError : null);
  return (
    <div className="flex flex-col gap-1.5" data-testid="coupon-box">
      <label htmlFor="coupon-code" className="text-sm font-medium text-sf-text">Discount code</label>
      <div className="flex gap-2">
        <input
          id="coupon-code"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") apply(e);
          }}
          maxLength={32}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "coupon-error" : undefined}
          className={sfInput}
        />
        <button type="button" onClick={apply} disabled={busy || draft.trim() === ""} className="inline-flex min-h-11 shrink-0 items-center rounded-sf border border-sf-border px-4 text-sm font-medium text-sf-text hover:bg-sf-bg disabled:opacity-40" data-testid="coupon-apply">
          Apply
        </button>
      </div>
      {error && (
        <p id="coupon-error" role="alert" className="text-xs font-medium text-sf-text" data-testid="coupon-error">
          <span aria-hidden="true">! </span>
          {error}
          {code && !localError && (
            <button type="button" onClick={() => setCouponCode(slug, null)} className="ml-2 underline">Clear code</button>
          )}
        </p>
      )}
    </div>
  );
}
