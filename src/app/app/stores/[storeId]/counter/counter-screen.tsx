"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { completeBillAction, counterQuoteAction, counterSearchAction, type CounterQuoteView } from "@/server/actions/ops";
import type { CounterItem } from "@/server/modules/counter";
import { Alert, Field, Input, buttonClass, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { formatMinor, minorToMajorString, parseMajorToMinor } from "@/lib/money";

interface BillLine {
  variantId: string;
  sku: string;
  label: string;
  unitPriceMinor: number;
  quantity: number;
  onHand: number | null;
}
const TENDERS = [
  { id: "cash", label: "Cash" },
  { id: "card", label: "Card at counter" },
  { id: "upi", label: "UPI at counter" },
] as const;

/**
 * Counter billing screen. The browser only keeps item ids and quantities; every price, discount, tax and the
 * total shown here comes from the server (same pricing engine as the online store), and the bill is priced
 * again when it is completed. Payment is RECORDED as received by the person billing.
 */
export function CounterScreen({ storeId, currency, billKey }: { storeId: string; currency: string; billKey: string }) {
  const [state, action] = useActionState(completeBillAction, { ok: false });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CounterItem[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [lines, setLines] = useState<BillLine[]>([]);
  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [quoteRaw, setQuote] = useState<CounterQuoteView | null>(null);
  const [quoting, startQuote] = useTransition();
  const [tender, setTender] = useState<(typeof TENDERS)[number]["id"]>("cash");
  const [tendered, setTendered] = useState("");
  const searchSeq = useRef(0);
  const quoteSeq = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const fe = state.fieldErrors ?? {};

  // Search as the cashier types (debounced). An exact SKU typed or scanned into the box is added on Enter.
  useEffect(() => {
    const seq = ++searchSeq.current;
    const term = query.trim();
    if (term === "") return;
    const t = setTimeout(async () => {
      const r = await counterSearchAction(storeId, term);
      if (seq !== searchSeq.current) return;
      setResults(r.items);
      setSearchError(r.error ?? null);
    }, 250);
    return () => clearTimeout(t);
  }, [query, storeId]);

  // Re-price whenever the cart or the applied code changes. Latest request wins.
  const cartKey = useMemo(() => JSON.stringify(lines.map((l) => [l.variantId, l.quantity])), [lines]);
  useEffect(() => {
    if (lines.length === 0) return;
    const seq = ++quoteSeq.current;
    startQuote(async () => {
      const q = await counterQuoteAction(storeId, lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), appliedCoupon);
      if (seq === quoteSeq.current) setQuote(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey, appliedCoupon, storeId]);

  const add = (it: CounterItem) => {
    setLines((cur) => {
      const found = cur.find((l) => l.variantId === it.variantId);
      if (found) return cur.map((l) => (l.variantId === it.variantId ? { ...l, quantity: Math.min(l.quantity + 1, 999) } : l));
      return [...cur, { variantId: it.variantId, sku: it.sku, label: it.label, unitPriceMinor: it.unitPriceMinor, quantity: 1, onHand: it.onHand }];
    });
    setQuery("");
    setResults(null);
    searchRef.current?.focus();
  };
  const setQty = (variantId: string, q: number) => setLines((cur) => (q < 1 ? cur.filter((l) => l.variantId !== variantId) : cur.map((l) => (l.variantId === variantId ? { ...l, quantity: Math.min(q, 999) } : l))));

  const quote = lines.length > 0 ? quoteRaw : null;
  const shownResults = query.trim() === "" ? null : results;
  const total = quote?.ok ? quote.totalMinor : undefined;
  const cashMinor = tendered.trim() === "" ? null : parseMajorToMinor(tendered, currency);
  const change = tender === "cash" && total !== undefined && cashMinor !== null && cashMinor >= total ? cashMinor - total : null;
  const short = tender === "cash" && total !== undefined && cashMinor !== null && cashMinor < total;
  const quoteLine = (id: string) => quote?.lines?.find((l) => l.variantId === id);
  const blocked = lines.length === 0 || !quote?.ok || !quote.orderable || quoting || short;

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_24rem] lg:items-start" data-testid="counter-screen">
      <div className="flex flex-col gap-5">
        <section className="rounded-xl border border-graphite-200 bg-white p-4" aria-labelledby="find-items">
          <h2 id="find-items" className="mb-2 text-sm font-semibold text-navy-900">Find an item</h2>
          <Field label="SKU or product name" name="counter-search" hint="Type a SKU or part of a name. Press Enter to add an exact SKU.">
            <Input
              ref={searchRef}
              name="counter-search"
              id="counter-search"
              data-testid="counter-search"
              value={query}
              autoComplete="off"
              autoFocus
              enterKeyHint="search"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const exact = shownResults?.find((r) => r.sku.toLowerCase() === query.trim().toLowerCase());
                if (exact) add(exact);
                else if (shownResults && shownResults.length === 1) add(shownResults[0]!);
              }}
            />
          </Field>
          {query.trim() !== "" && searchError && <p className="mt-2 text-sm text-danger-700" role="alert">{searchError}</p>}
          {shownResults && (
            <ul className="mt-3 flex flex-col gap-2" data-testid="counter-results" aria-label="Matching items">
              {shownResults.length === 0 && <li className="text-sm text-graphite-600">No active item matches. Check the SKU or add the product first.</li>}
              {shownResults.map((it) => {
                const out = it.trackStock && !it.allowNegative && (it.onHand ?? 0) <= 0;
                return (
                  <li key={it.variantId}>
                    <button
                      type="button"
                      onClick={() => add(it)}
                      disabled={out}
                      data-testid={`counter-result-${it.sku}`}
                      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border border-graphite-300 bg-white px-3 py-2 text-left hover:bg-graphite-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-graphite-900">{it.label}</span>
                        <span className="block text-xs text-graphite-600">
                          {it.sku} · {it.onHand === null ? "stock not tracked" : out ? "sold out" : `${it.onHand} in stock`}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold text-navy-900">{formatMinor(it.unitPriceMinor, currency)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-graphite-200 bg-white p-4" aria-labelledby="bill-heading">
          <h2 id="bill-heading" className="mb-2 text-sm font-semibold text-navy-900">Bill</h2>
          {lines.length === 0 ? (
            <p className="text-sm text-graphite-600" data-testid="bill-empty">No items yet. Search above and tap an item to add it.</p>
          ) : (
            <ul className="divide-y divide-graphite-200" data-testid="bill-lines">
              {lines.map((l) => {
                const ql = quoteLine(l.variantId);
                return (
                  <li key={l.variantId} className="flex flex-col gap-2 py-3" data-testid="bill-line">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-graphite-900">{l.label}</p>
                        <p className="text-xs text-graphite-600">{l.sku} · {formatMinor(l.unitPriceMinor, currency)} each</p>
                      </div>
                      <p className="shrink-0 text-sm font-semibold text-navy-900">{ql?.lineTotalMinor != null ? formatMinor(ql.lineTotalMinor, currency) : formatMinor(l.unitPriceMinor * l.quantity, currency)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" aria-label={`Fewer ${l.label}`} onClick={() => setQty(l.variantId, l.quantity - 1)} className={cx(buttonClass("secondary", undefined, "md"), "w-11 px-0")}>−</button>
                      <span className="min-w-8 text-center text-base font-semibold" data-testid="bill-qty" aria-live="polite">{l.quantity}</span>
                      <button type="button" aria-label={`More ${l.label}`} onClick={() => setQty(l.variantId, l.quantity + 1)} className={cx(buttonClass("secondary", undefined, "md"), "w-11 px-0")}>+</button>
                      <button type="button" onClick={() => setQty(l.variantId, 0)} className="ml-auto min-h-11 px-2 text-sm font-medium text-danger-700 underline">Remove</button>
                    </div>
                    {ql?.problem && <p className="text-sm font-medium text-danger-700" role="alert">{ql.problem}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <form action={action} noValidate className="flex flex-col gap-4 rounded-xl border border-graphite-200 bg-white p-4 lg:sticky lg:top-4" data-testid="counter-form">
        <input type="hidden" name="storeId" value={storeId} />
        <input type="hidden" name="billKey" value={billKey} />
        <input type="hidden" name="lines" value={JSON.stringify(lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })))} />
        <input type="hidden" name="couponCode" value={appliedCoupon} />
        <input type="hidden" name="tender" value={tender} />
        <input type="hidden" name="expectedTotal" value={total ?? ""} />
        {state.message && <Alert tone="danger">{state.message}</Alert>}

        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label="Discount code (optional)" name="coupon-input" error={quote?.couponError ?? undefined}>
              <Input name="coupon-input" id="coupon-input" value={coupon} onChange={(e) => setCoupon(e.target.value)} autoCapitalize="characters" maxLength={32} data-testid="coupon-input" invalid={!!quote?.couponError} />
            </Field>
          </div>
          <button type="button" onClick={() => setAppliedCoupon(coupon.trim())} className={buttonClass("secondary", undefined, "md")} data-testid="coupon-apply">Apply</button>
        </div>

        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm" data-testid="bill-totals" aria-busy={quoting}>
          {quote?.ok ? (
            <>
              <dt className="text-graphite-600">Items</dt>
              <dd className="text-right">{formatMinor(quote.subtotalMinor!, currency)}</dd>
              {quote.discountMinor! > 0 && (
                <>
                  <dt className="text-graphite-600">Discount {quote.coupon ? `(${quote.coupon})` : ""}</dt>
                  <dd className="text-right">−{formatMinor(quote.discountMinor!, currency)}</dd>
                </>
              )}
              {quote.taxLines?.map((t) => (
                <div key={t.label} className="contents">
                  <dt className="text-graphite-600">{t.label}{quote.taxInclusive ? " (included)" : ""}</dt>
                  <dd className="text-right">{formatMinor(t.amountMinor, currency)}</dd>
                </div>
              ))}
              <dt className="border-t border-graphite-200 pt-2 text-base font-semibold text-navy-900">Total</dt>
              <dd className="border-t border-graphite-200 pt-2 text-right text-base font-semibold text-navy-900" data-testid="counter-total">{formatMinor(quote.totalMinor!, currency)}</dd>
            </>
          ) : (
            <>
              <dt className="text-graphite-600">Total</dt>
              <dd className="text-right text-graphite-600" data-testid="counter-total">{quote?.error ?? (lines.length ? "Pricing…" : "—")}</dd>
            </>
          )}
        </dl>
        <p className="-mt-2 text-xs text-graphite-500">Prices, discount and tax are worked out by the server with the same rules as your online store.</p>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-navy-900">Payment received</legend>
          <div className="grid grid-cols-3 gap-2">
            {TENDERS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tender === t.id}
                data-testid={`tender-${t.id}`}
                onClick={() => setTender(t.id)}
                className={cx("min-h-14 rounded-lg border px-2 text-sm font-medium", tender === t.id ? "border-navy-900 bg-navy-900 text-white" : "border-graphite-300 bg-white text-graphite-800 hover:bg-graphite-50")}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tender === "cash" && (
            <>
              <Field label="Cash received (optional)" name="tendered" error={fe.tendered ?? fe.tenderedMinor} hint={total !== undefined ? `Leave empty if exact: ${formatMinor(total, currency)}.` : undefined}>
                <Input name="tendered" id="tendered" inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} data-testid="cash-received" invalid={short || !!fe.tendered} />
              </Field>
              {short && <p className="text-sm font-medium text-danger-700" role="alert">Less than the total.</p>}
              {change !== null && change > 0 && (
                <p className="rounded-lg bg-success-50 px-3 py-2 text-sm font-semibold text-success-700" data-testid="cash-change">Give back {formatMinor(change, currency)} ({minorToMajorString(change, currency)})</p>
              )}
            </>
          )}
          <p className="text-xs text-graphite-500">You record what you received. DigiTechzo does not process card or UPI payments: use your own card machine or UPI app, then record it here.</p>
        </fieldset>

        <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          <legend className="mb-1 text-sm font-semibold text-navy-900">Customer (optional)</legend>
          <Field label="Name" name="customerName" error={fe["customerName"]}>
            <Input name="customerName" id="customerName" maxLength={100} autoComplete="off" />
          </Field>
          <Field label="Phone" name="customerPhone" error={fe["customerPhone"]}>
            <Input name="customerPhone" id="customerPhone" type="tel" inputMode="tel" maxLength={20} autoComplete="off" />
          </Field>
        </fieldset>

        <SubmitButton pendingLabel="Saving bill…" disabled={blocked} className="min-h-14 text-base">
          <span data-testid="complete-bill">Complete bill{total !== undefined ? ` · ${formatMinor(total, currency)}` : ""}</span>
        </SubmitButton>
      </form>
    </div>
  );
}
