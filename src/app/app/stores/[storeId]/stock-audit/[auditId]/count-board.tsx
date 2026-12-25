"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { ProductPicture, commerceCss as css } from "@/components/commerce/pieces";
import { useActionResult } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { cx, inputClass } from "@/components/ui";

interface Line {
  id: string;
  variantId: string;
  sku: string;
  label: string;
  countedQty: number | null;
}

const STEP = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-xl font-bold text-hue-ink shadow-e1 transition-transform duration-200 ease-spring hover:scale-105 active:scale-90";

/**
 * The counting shelf. Boxes hold what is typed on this screen; `saved` is what the server has stored, and both
 * are named so a filled box is never mistaken for a saved one. Empty boxes are skipped, zero is a real count.
 */
export function CountBoard({ lines, saved }: { lines: Line[]; saved: number }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.variantId, l.countedQty === null ? "" : String(l.countedQty)])));
  // Taken when the filter is tapped, so a row does not vanish while its number is being typed.
  const [hidden, setHidden] = useState<Set<string> | null>(null);
  const result = useActionResult();
  const isCount = (id: string) => /^\d{1,7}$/.test(v[id]!.trim());
  /** Refused by the last save and not corrected since. */
  const bad = (id: string) => !!result.fieldErrors?.[`count-${id}`] && v[id]!.trim() !== "" && !isCount(id);
  const badCount = lines.filter((l) => bad(l.variantId)).length;
  const filled = lines.filter((l) => isCount(l.variantId)).length;
  const step = (id: string, by: number) =>
    setV((cur) => {
      const n = Number.parseInt(cur[id] ?? "", 10);
      return { ...cur, [id]: String(Math.max(0, (Number.isFinite(n) ? n : 0) + by)) };
    });
  const chip = (on: boolean) => cx("min-h-11 rounded-full px-4 text-sm font-semibold transition-transform duration-200 ease-spring active:scale-95", on ? "bg-navy-900 text-white" : "border border-graphite-300 bg-white text-graphite-700");

  return (
    <>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Which items to show">
        <button type="button" aria-pressed={hidden === null} className={chip(hidden === null)} onClick={() => setHidden(null)}>All items</button>
        <button type="button" aria-pressed={hidden !== null} className={chip(hidden !== null)} onClick={() => setHidden(new Set(lines.filter((l) => isCount(l.variantId)).map((l) => l.variantId)))}>Still to count</button>
      </div>
      {hidden !== null && hidden.size === lines.length && <p className="rounded-2xl bg-hue-soft p-4 text-sm font-medium text-navy-900">Every box is filled. Save, then review the differences.</p>}
      <ul className="grid gap-3 md:grid-cols-2" data-testid="count-lines">
        {lines.map((l) => {
          const value = v[l.variantId]!;
          const done = isCount(l.variantId);
          const wrong = bad(l.variantId);
          return (
            <li
              key={l.id}
              data-testid="count-line"
              className={cx("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius-card)] border-2 p-3 transition-colors duration-300", wrong ? "border-danger-700 bg-white" : done ? "border-hue bg-hue-soft" : "border-graphite-200 bg-white", hidden?.has(l.variantId) && !wrong && "hidden")}
            >
              <span className="relative shrink-0">
                <ProductPicture name={l.label} className="h-14 w-14 rounded-2xl" />
                {done && <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-6 w-6 animate-pop items-center justify-center rounded-full bg-navy-900 text-white"><Icon name="check" size="sm" /></span>}
              </span>
              <label htmlFor={`count-${l.variantId}`} className="min-w-[7rem] flex-1">
                <span className="line-clamp-2 break-words text-sm font-semibold leading-5 text-navy-900">{l.label}</span>
                <span className="block break-all font-mono text-xs text-graphite-700">{l.sku}</span>
              </label>
              <input type="hidden" name={`had-${l.variantId}`} value={l.countedQty === null ? "0" : "1"} />
              <span className="ml-auto flex items-center gap-1.5">
                <button type="button" aria-label={`One fewer of ${l.sku}`} className={STEP} onClick={() => step(l.variantId, -1)}><span aria-hidden="true">−</span></button>
                <input
                  id={`count-${l.variantId}`}
                  name={`count-${l.variantId}`}
                  data-testid={`count-${l.sku}`}
                  inputMode="numeric"
                  autoComplete="off"
                  value={value}
                  onChange={(e) => setV((cur) => ({ ...cur, [l.variantId]: e.target.value }))}
                  aria-label={`Counted quantity for ${l.sku}`}
                  aria-invalid={wrong || undefined}
                  aria-describedby={wrong ? `count-${l.variantId}-error` : undefined}
                  className={cx(inputClass(wrong), "!min-h-12 !w-[4.5rem] !px-1 text-center !text-xl font-extrabold tabular")}
                />
                <button type="button" aria-label={`One more of ${l.sku}`} className={STEP} onClick={() => step(l.variantId, 1)}><span aria-hidden="true">+</span></button>
              </span>
              {wrong && <p id={`count-${l.variantId}-error`} className="w-full text-right text-sm font-medium text-danger-700">{result.fieldErrors![`count-${l.variantId}`]}</p>}
            </li>
          );
        })}
      </ul>
      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex items-center gap-3 rounded-[1.75rem] bg-navy-900 p-2.5 pl-5 text-white shadow-e4 md:bottom-6 md:mr-40">
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-1.5"><span key={filled} className={cx(css.bump, "text-2xl font-extrabold leading-7 tabular")}>{filled}</span><span className="text-sm">of {lines.length} filled in</span></p>
          <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded-full bg-white/20"><span className="block h-full origin-left rounded-full bg-hue transition-transform duration-500 ease-spring" style={{ transform: `scaleX(${lines.length ? filled / lines.length : 0})` }} /></span>
          {badCount > 0 ? (
            <p className="mt-1 text-xs font-semibold" data-testid="count-problem">Not saved: {badCount === 1 ? "1 box needs" : `${badCount} boxes need`} a whole number</p>
          ) : (
            <p className="mt-1 text-xs text-white/85">{saved} of {lines.length} counted so far (saved)</p>
          )}
        </div>
        <SubmitButton pendingLabel="Saving…" className="min-h-14 rounded-[1.25rem] !bg-white px-5 !text-base !font-bold !text-navy-900">Save counts</SubmitButton>
      </div>
    </>
  );
}
