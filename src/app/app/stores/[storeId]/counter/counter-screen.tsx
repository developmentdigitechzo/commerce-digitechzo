"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { completeBillAction, counterQuoteAction, type CounterQuoteView } from "@/server/actions/ops";
import type { CounterItem } from "@/server/modules/counter";
import { Alert, Field, Input, buttonClass, cx, inputClass } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { hueFor } from "@/components/commerce/look";
import { ProductPicture, commerceCss as css } from "@/components/commerce/pieces";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";
import { formatMinor, parseMajorToMinor } from "@/lib/money";

interface BillLine {
  variantId: string;
  sku: string;
  label: string;
  unitPriceMinor: number;
  quantity: number;
  onHand: number | null;
}
const TENDERS = [
  { id: "cash", label: "Cash", icon: "billing" },
  { id: "card", label: "Card at counter", icon: "lock" },
  { id: "upi", label: "UPI at counter", icon: "bolt" },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

const STEP = "flex h-11 w-11 items-center justify-center rounded-full bg-white text-xl font-bold text-hue-ink shadow-e1 transition-transform duration-200 ease-spring hover:scale-105 active:scale-90";

const OFFLINE = "No connection, so the total could not be worked out. The bill is safe on this screen.";

async function lookUp(storeId: string, term: string): Promise<{ items: CounterItem[]; error?: string }> {
  try {
    // A hanging connection must not hold up the bill: after eight seconds the scan is reported as missed.
    const res = await fetch(`/api/app/stores/${storeId}/counter-items?q=${encodeURIComponent(term)}`, { signal: AbortSignal.timeout(8000) });
    return (await res.json()) as { items: CounterItem[]; error?: string };
  } catch {
    return { items: [], error: "no connection, scan it again when you are back online" };
  }
}

/**
 * Counter billing screen. The browser only keeps item ids and quantities; every price, discount, tax and the
 * total shown here comes from the server (same pricing engine as the online store), and the bill is priced
 * again when it is completed. Payment is RECORDED as received by the person billing.
 */
export function CounterScreen({ storeId, currency, billKey, quick }: { storeId: string; currency: string; billKey: string; /** First active items, ready to tap before anything is typed. */ quick: CounterItem[] }) {
  const [state, form] = useKeptForm(completeBillAction, { lost: "We could not reach the server. Check your connection and press Complete bill again: the same bill is never saved twice." });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CounterItem[] | null>(null);
  const [resultsFor, setResultsFor] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [lines, setLines] = useState<BillLine[]>([]);
  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [quoteRaw, setQuote] = useState<CounterQuoteView | null>(null);
  const [quoting, startQuote] = useTransition();
  const [tender, setTender] = useState<(typeof TENDERS)[number]["id"]>("cash");
  const [tendered, setTendered] = useState("");
  /** Scans that could not be added, kept on screen until the cashier has seen them. */
  const [missed, setMissed] = useState<{ term: string; why: string; times: number }[]>([]);
  const [looking, setLooking] = useState(0);
  const [retry, setRetry] = useState(0);
  const [touched, setTouched] = useState<{ id: string; n: number } | null>(null);
  const [billInView, setBillInView] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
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
      const r = await lookUp(storeId, term);
      if (seq !== searchSeq.current) return;
      setResults(r.items);
      setResultsFor(r.error ? "" : term); // a failed lookup is not an answer: Enter must ask again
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
      const q = await counterQuoteAction(storeId, lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), appliedCoupon).catch((): CounterQuoteView => ({ ok: false, error: OFFLINE }));
      if (seq === quoteSeq.current) setQuote(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey, appliedCoupon, storeId, retry]);

  // The bill scrolls inside its own box on a computer: keep the line that just changed in sight.
  useEffect(() => {
    const box = scrollRef.current;
    if (!touched || !box || box.scrollHeight <= box.clientHeight) return;
    const line = box.querySelector(`[data-line="${touched.id}"]`);
    if (!line) return;
    const l = line.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (l.bottom > b.bottom) box.scrollTop += l.bottom - b.bottom + 12;
    else if (l.top < b.top) box.scrollTop -= b.top - l.top + 12;
  }, [touched]);

  // The phone bar only leads to the bill; it steps aside once the bill itself is on screen.
  useEffect(() => {
    const bill = document.getElementById("bill");
    if (!bill) return;
    const seen = new IntersectionObserver(([e]) => setBillInView(!!e?.isIntersecting), { rootMargin: "0px 0px -35% 0px" });
    seen.observe(bill);
    return () => seen.disconnect();
  }, []);

  const miss = (term: string, why: string) =>
    setMissed((cur) => {
      const times = (cur.find((m) => m.term === term)?.times ?? 0) + 1;
      return [...cur.filter((m) => m.term !== term), { term, why, times }];
    });
  const addLine = (it: CounterItem) => {
    setLines((cur) => {
      const found = cur.find((l) => l.variantId === it.variantId);
      if (found) return cur.map((l) => (l.variantId === it.variantId ? { ...l, quantity: Math.min(l.quantity + 1, 999) } : l));
      return [...cur, { variantId: it.variantId, sku: it.sku, label: it.label, unitPriceMinor: it.unitPriceMinor, quantity: 1, onHand: it.onHand }];
    });
    setTouched((t) => ({ id: it.variantId, n: (t?.n ?? 0) + 1 }));
    // Scanning it again settles one of the scans that were missed, not all of them.
    setMissed((cur) => cur.flatMap((m) => (m.term.toLowerCase() !== it.sku.toLowerCase() ? [m] : m.times > 1 ? [{ ...m, times: m.times - 1 }] : [])));
  };
  const add = (it: CounterItem) => {
    addLine(it);
    setQuery("");
    setResults(null);
    // Back to the scanner box on a counter computer; on a phone this would only open the keyboard.
    if (window.matchMedia("(pointer: fine)").matches) searchRef.current?.focus();
  };
  // A barcode scanner types and presses Enter in one go, and the next scan may start at once. So Enter takes the
  // text, empties the box for the next scan, and each lookup finishes on its own whatever is typed meanwhile.
  // Old results never decide what is added.
  const addTyped = async (typed: string) => {
    const term = typed.trim();
    if (term === "") return;
    const sameSku = (it: CounterItem) => it.sku.toLowerCase() === term.toLowerCase();
    let items = resultsFor === term ? results : null;
    const known = items?.find(sameSku) ?? quick.find(sameSku) ?? (items?.length === 1 ? items[0] : undefined);
    if (known) return add(known);
    setQuery("");
    setResults(null);
    let error: string | undefined;
    if (!items) {
      setLooking((n) => n + 1);
      const r = await lookUp(storeId, term);
      setLooking((n) => n - 1);
      items = r.items;
      error = r.error;
    }
    const pick = items.find(sameSku) ?? (items.length === 1 ? items[0] : undefined);
    if (pick) return addLine(pick);
    if (items.length === 0) {
      return miss(term, error ?? "no active item matches");
    }
    // Several items share this text: show them again, selected so that a new scan replaces it.
    if (searchRef.current && searchRef.current.value !== "") return miss(term, "several items match, search for it by name");
    setQuery(term);
    setResults(items);
    setResultsFor(term);
    requestAnimationFrame(() => searchRef.current?.select());
  };
  const setQty = (variantId: string, q: number) => setLines((cur) => (q < 1 ? cur.filter((l) => l.variantId !== variantId) : cur.map((l) => (l.variantId === variantId ? { ...l, quantity: Math.min(q, 999) } : l))));

  const quote = lines.length > 0 ? quoteRaw : null;
  const shownResults = query.trim() === "" ? null : results;
  const total = quote?.ok ? quote.totalMinor : undefined;
  const cashMinor = tendered.trim() === "" ? null : parseMajorToMinor(tendered, currency);
  const change = tender === "cash" && total !== undefined && cashMinor !== null && cashMinor >= total ? cashMinor - total : null;
  const short = tender === "cash" && total !== undefined && cashMinor !== null && cashMinor < total;
  const cashError = tender === "cash" ? (fe.tendered ?? fe.tenderedMinor) : undefined;
  const quoteLine = (id: string) => quote?.lines?.find((l) => l.variantId === id);
  const blocked = lines.length === 0 || !quote?.ok || !quote.orderable || quoting || short || looking > 0;

  const units = lines.reduce((n, l) => n + l.quantity, 0);
  const inBill = (id: string) => lines.find((l) => l.variantId === id)?.quantity ?? 0;
  const tiles = shownResults ?? quick;
  const totalText = total !== undefined ? formatMinor(total, currency) : null;

  return (
    <div className="hue-coral grid gap-5 lg:grid-cols-[1fr_24rem] lg:items-start" data-testid="counter-screen">
      <div className="flex min-w-0 flex-col gap-4">
        <section aria-labelledby="find-items">
          <h2 id="find-items" className="sr-only">Find an item</h2>
          <Field label="SKU or product name" name="counter-search" hint="Type a SKU or part of a name. Press Enter to add an exact SKU.">
            <span className="relative block">
              <Icon name="search" size="lg" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-hue-ink" />
              <Input
                ref={searchRef}
                name="counter-search"
                id="counter-search"
                data-testid="counter-search"
                value={query}
                autoComplete="off"
                autoFocus
                enterKeyHint="search"
                className={cx(inputClass(), "!min-h-14 !rounded-full !pl-13 !text-lg font-medium shadow-e1")}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  void addTyped(e.currentTarget.value);
                }}
              />
            </span>
          </Field>
          {query.trim() !== "" && searchError && <p className="mt-2 text-sm text-danger-700" role="alert">{searchError}</p>}
          {looking > 0 && <p className="mt-2 text-sm font-medium text-graphite-700" role="status">Looking up the scanned item…</p>}
          {missed.length > 0 && (
            <div role="alert" data-testid="scan-missed" className="mt-2 flex animate-rise-in items-start gap-3 rounded-2xl bg-danger-50 py-2 pl-4 pr-2 text-sm text-danger-700">
              <ul className="max-h-40 min-w-0 flex-1 overflow-y-auto py-1.5">
                {missed.map((m) => (
                  <li key={m.term} className="break-words"><strong>{m.term}</strong>{m.times > 1 ? ` (${m.times} scans)` : ""} was not added: {m.why}</li>
                ))}
              </ul>
              <button type="button" onClick={() => setMissed([])} className="min-h-11 shrink-0 rounded-full px-3 font-semibold underline underline-offset-4">OK</button>
            </div>
          )}
        </section>

        <ul
          className="stagger grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4"
          data-testid={shownResults ? "counter-results" : "counter-quick"}
          aria-label={shownResults ? "Matching items" : "Tap to add"}
        >
          {tiles.length === 0 && (
            <li className="col-span-full rounded-[var(--radius-card)] bg-hue-soft p-5 text-sm text-graphite-700">
              {shownResults ? "No active item matches. Check the SKU or add the product first." : "No active items to sell yet. Add a product and set it to Active first."}
            </li>
          )}
          {tiles.map((it) => {
            const out = it.trackStock && !it.allowNegative && (it.onHand ?? 0) <= 0;
            const n = inBill(it.variantId);
            return (
              <li key={it.variantId} className={cx(hueFor(it.label), "min-w-0")}>
                <button
                  type="button"
                  onClick={() => add(it)}
                  disabled={out}
                  data-testid={`counter-result-${it.sku}`}
                  className={cx(
                    "relative flex h-full w-full flex-col overflow-hidden rounded-[1.25rem] bg-white text-left shadow-e1 transition-[transform,box-shadow] duration-200 ease-spring hover:shadow-e2 active:scale-90 disabled:cursor-not-allowed",
                    n > 0 && "outline outline-[3px] outline-navy-900",
                  )}
                >
                  <ProductPicture name={it.label} className={cx("aspect-[4/3] w-full", out && "opacity-50 grayscale")} />
                  {n > 0 ? (
                    <span key={n} className={cx(css.bump, "absolute right-1.5 top-1.5 flex h-9 min-w-9 items-center justify-center rounded-full bg-navy-900 px-2 text-base font-extrabold text-white tabular")}>
                      {n}
                      <span className="sr-only"> in this bill. </span>
                    </span>
                  ) : (
                    !out && <span aria-hidden="true" className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-white text-hue-ink shadow-e1"><Icon name="add" /></span>
                  )}
                  <span className="flex min-w-0 flex-1 flex-col px-2.5 pb-2.5 pt-2">
                    <span className="text-[0.9375rem] font-extrabold leading-5 tracking-tight text-navy-900 tabular">{formatMinor(it.unitPriceMinor, currency)}</span>
                    <span className="line-clamp-2 break-words text-xs font-medium leading-4 text-graphite-900">{it.label}</span>
                    <span className={cx("mt-auto break-words pt-1 text-[0.6875rem] leading-4", out ? "font-semibold text-danger-700" : "text-graphite-600")}>
                      <span className="block truncate">{it.sku}</span> {it.onHand === null ? "stock not tracked" : out ? "sold out" : `${it.onHand} in stock`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {lines.length > 0 && !billInView && (
          <a
            href="#bill"
            className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex min-h-16 animate-rise-in items-center gap-3 rounded-full bg-navy-900 py-2 pl-3 pr-5 text-white shadow-e4 transition-transform duration-200 ease-spring active:scale-[0.97] md:bottom-4 lg:hidden"
          >
            <span key={units} className={cx(css.bump, "flex h-11 min-w-11 items-center justify-center rounded-full bg-hue px-2 text-lg font-extrabold text-navy-950 tabular")}>{units}</span>
            <span className="min-w-0 flex-1">
              <span key={totalText ?? "wait"} className={cx(css.bump, "block text-xl font-extrabold leading-6 tracking-tight tabular")}>{totalText ?? (quote?.error ? "Check the bill" : "Pricing…")}</span>
              <span className="block text-xs text-white/80">{units === 1 ? "1 item" : `${units} items`} so far</span>
            </span>
            <span className="inline-flex items-center gap-1 text-sm font-bold">See bill <Icon name="next" size="sm" /></span>
          </a>
        )}
      </div>

      <form
        id="bill"
        {...form}
        noValidate
        className="flex min-w-0 scroll-mt-20 flex-col overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2 lg:sticky lg:top-20"
        data-testid="counter-form"
      >
        <input type="hidden" name="storeId" value={storeId} />
        <input type="hidden" name="billKey" value={billKey} />
        <input type="hidden" name="lines" value={JSON.stringify(lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })))} />
        <input type="hidden" name="couponCode" value={appliedCoupon} />
        <input type="hidden" name="tender" value={tender} />
        <input type="hidden" name="expectedTotal" value={total ?? ""} />

        <div className="flex items-center justify-between bg-hue-soft px-5 py-3 lg:py-1.5">
          <h2 id="bill-heading" className="text-lg font-bold text-navy-900">Bill</h2>
          <span key={units} className={cx(css.bump, "rounded-full bg-white px-3 py-1 text-sm font-bold text-hue-ink tabular")}>{units === 1 ? "1 item" : `${units} items`}</span>
        </div>

        <div ref={scrollRef} data-testid="bill-scroll" className="flex min-h-0 flex-1 flex-col gap-4 p-4 sm:p-5 lg:max-h-[max(9.75rem,calc(100dvh-35.25rem))] lg:overflow-y-auto">
          {lines.length === 0 ? (
            <p className="rounded-2xl border-2 border-dashed border-graphite-300 px-4 py-6 text-center text-sm text-graphite-700" data-testid="bill-empty">No items yet. Tap a tile, or search, to add an item.</p>
          ) : (
            <ul className="flex flex-col gap-3" data-testid="bill-lines">
              {lines.map((l) => {
                const ql = quoteLine(l.variantId);
                return (
                  <li key={l.variantId} data-line={l.variantId} className="animate-rise-in" data-testid="bill-line">
                    <div className="flex items-center gap-3">
                      <ProductPicture name={l.label} className="h-12 w-12 shrink-0 rounded-2xl" />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 break-words text-sm font-semibold leading-5 text-navy-900">{l.label}</p>
                        <p className="break-words text-xs text-graphite-600">{l.sku} · {formatMinor(l.unitPriceMinor, currency)} each</p>
                      </div>
                      <p key={l.quantity} className={cx(css.bump, "shrink-0 font-bold text-navy-900 tabular")}>{ql?.lineTotalMinor != null ? formatMinor(ql.lineTotalMinor, currency) : formatMinor(l.unitPriceMinor * l.quantity, currency)}</p>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between pl-[3.75rem]">
                      <div className="flex items-center rounded-full bg-hue-soft p-0.5">
                        <button type="button" aria-label={`Fewer ${l.label}`} onClick={() => setQty(l.variantId, l.quantity - 1)} className={STEP}><span aria-hidden="true">−</span></button>
                        <span key={l.quantity} className={cx(css.bump, "min-w-9 text-center text-base font-extrabold text-navy-900 tabular")} data-testid="bill-qty" aria-live="polite">{l.quantity}</span>
                        <button type="button" aria-label={`More ${l.label}`} onClick={() => setQty(l.variantId, l.quantity + 1)} className={STEP}><span aria-hidden="true">+</span></button>
                      </div>
                      <button type="button" onClick={() => setQty(l.variantId, 0)} className="min-h-11 rounded-full px-3 text-sm font-medium text-danger-700 underline underline-offset-4">Remove</button>
                    </div>
                    {ql?.problem && <p className="mt-1 text-sm font-medium text-danger-700" role="alert">{ql.problem}</p>}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label="Discount code (optional)" name="coupon-input" error={quote?.couponError ?? undefined}>
                <Input name="coupon-input" id="coupon-input" value={coupon} onChange={(e) => setCoupon(e.target.value)} autoCapitalize="characters" maxLength={32} data-testid="coupon-input" invalid={!!quote?.couponError} />
              </Field>
            </div>
            <button type="button" onClick={() => setAppliedCoupon(coupon.trim())} className={buttonClass("secondary", undefined, "md")} data-testid="coupon-apply">Apply</button>
          </div>

          {quote?.ok && (quote.discountMinor! > 0 || !!quote.taxLines?.length) && (
            <dl className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1.5 rounded-2xl bg-graphite-50 p-4 text-sm" data-testid="bill-totals" aria-busy={quoting}>
              <dt className="text-graphite-700">Items</dt>
              <dd className="text-right tabular">{formatMinor(quote.subtotalMinor!, currency)}</dd>
              {quote.discountMinor! > 0 && (
                <>
                  <dt className="font-medium text-success-700">Discount {quote.coupon ? `(${quote.coupon})` : ""}</dt>
                  <dd className="text-right font-medium text-success-700 tabular">−{formatMinor(quote.discountMinor!, currency)}</dd>
                </>
              )}
              {quote.taxLines?.map((t) => (
                <div key={t.label} className="contents">
                  <dt className="text-graphite-700">{t.label}{quote.taxInclusive ? " (included)" : ""}</dt>
                  <dd className="text-right tabular">{formatMinor(t.amountMinor, currency)}</dd>
                </div>
              ))}
            </dl>
          )}

          <fieldset className="grid min-w-0 grid-cols-2 gap-3">
            <legend className="mb-2 text-sm font-bold text-navy-900">Customer (optional)</legend>
            <Field label="Name" name="customerName" error={fe["customerName"]}>
              <Input name="customerName" id="customerName" invalid={!!fe["customerName"]} maxLength={100} autoComplete="off" />
            </Field>
            <Field label="Phone" name="customerPhone" error={fe["customerPhone"]}>
              <Input name="customerPhone" id="customerPhone" invalid={!!fe["customerPhone"]} type="tel" inputMode="tel" maxLength={20} autoComplete="off" />
            </Field>
          </fieldset>
          <p className="text-xs text-graphite-600">You record what you received. DigiTechzo does not process card or UPI payments: use your own card machine or UPI app, then record it here.</p>
          <p className="text-xs text-graphite-600">Prices, discount and tax are worked out by the server with the same rules as your online store.</p>
        </div>

        {/* Always in sight on a computer: what to pay, how it was paid, and the button. Only the part above scrolls. */}
        <div className="flex flex-col gap-3 border-t-2 border-dashed border-graphite-300 bg-white p-4 lg:gap-2 lg:py-3 lg:shadow-[0_-12px_24px_-18px_rgb(11_27_51/0.35)]">
          <div className="flex min-h-10 items-center justify-between gap-3" aria-busy={quoting}>
            <span className="text-base font-bold text-navy-900">Total</span>
            {total !== undefined ? (
              <span className="text-right text-3xl font-extrabold tracking-[-0.03em] text-navy-900 tabular" data-testid="counter-total"><span key={total} className={cx(css.bump, "inline-block")}>{formatMinor(total, currency)}</span></span>
            ) : (
              <span className="text-right text-sm text-graphite-700" data-testid="counter-total" role={quote?.error ? "alert" : undefined}>{quote?.error ?? (lines.length ? "Pricing…" : "—")}</span>
            )}
          </div>
          {quote?.error === OFFLINE && !quoting && (
            <button type="button" onClick={() => setRetry((n) => n + 1)} className={buttonClass("secondary", undefined, "md")}>Try again</button>
          )}
          <fieldset className="min-w-0">
            <legend className="sr-only">Payment received</legend>
            <div className="grid grid-cols-3 gap-2">
              {TENDERS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={tender === t.id}
                  data-testid={`tender-${t.id}`}
                  onClick={() => setTender(t.id)}
                  className={cx(
                    "flex min-h-12 items-center justify-center gap-1.5 rounded-2xl px-2 text-left text-xs font-semibold leading-4 transition-[transform,background-color] duration-200 ease-spring active:scale-90",
                    tender === t.id ? "bg-navy-900 text-white shadow-e2" : "bg-hue-soft text-hue-ink hover:-translate-y-0.5",
                  )}
                >
                  <Icon name={t.icon} size="sm" className={cx("shrink-0", tender === t.id && "animate-pop")} />
                  {t.label}
                </button>
              ))}
            </div>
            {tender === "cash" && (
              <div className="mt-2.5 flex items-center lg:mt-2 justify-between gap-3">
                <label htmlFor="tendered" className="text-sm font-medium text-graphite-900">Cash received <span className="block text-xs font-normal text-graphite-600">Empty if exact</span></label>
                <Input name="tendered" id="tendered" inputMode="decimal" autoComplete="off" value={tendered} onChange={(e) => setTendered(e.target.value)} data-testid="cash-received" invalid={short || !!cashError} aria-describedby={short || cashError ? "tendered-error" : undefined} className={cx(inputClass(short || !!cashError), "!w-36 text-right font-semibold tabular")} />
              </div>
            )}
            {(short || cashError) && <p id="tendered-error" className="mt-1 text-right text-sm font-medium text-danger-700" role="alert">{short ? "Less than the total." : cashError}</p>}
            {change !== null && change > 0 && (
              <p key={change} className="mt-2 animate-pop rounded-2xl bg-success-50 px-4 py-2 text-lg font-extrabold text-success-700" data-testid="cash-change">Give back {formatMinor(change, currency)}</p>
            )}
          </fieldset>
          {state.message && <div data-form-message><Alert tone="danger">{state.message}</Alert></div>}
          <SubmitButton pendingLabel="Saving bill…" disabled={blocked} className="min-h-14 w-full rounded-2xl !text-lg !font-bold">
            <span data-testid="complete-bill">Complete bill{totalText ? ` · ${totalText}` : ""}</span>
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}
