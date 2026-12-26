"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { buttonClass, inputClass } from "@/components/ui";
import { S } from "./strings";

/** Add/remove list of short phrases. Each value is submitted as a repeated hidden input named `name`. */
export function ChipInput({
  label,
  hint,
  name,
  values,
  onChange,
  max,
  maxLength,
  error,
  disabled,
}: {
  label: string;
  hint: string;
  name: string;
  values: string[];
  onChange: (next: string[]) => void;
  max: number;
  maxLength: number;
  error?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const full = values.length >= max;
  const add = () => {
    const v = draft.replace(/\s+/g, " ").trim();
    if (!v || full || values.some((x) => x.toLowerCase() === v.toLowerCase())) {
      setDraft("");
      return;
    }
    onChange([...values, v]);
    setDraft("");
  };
  // Text left in the box counts when the form is saved: it goes along as a hidden value, and becomes a chip right after.
  // Not on blur: the page would move under the Save button in the middle of the click.
  const pending = draft.replace(/\s+/g, " ").trim();
  const waiting = pending !== "" && !full && !values.some((x) => x.toLowerCase() === pending.toLowerCase());
  const box = useRef<HTMLInputElement>(null);
  const addNow = useRef(add);
  useEffect(() => {
    addNow.current = add;
  });
  useEffect(() => {
    const form = box.current?.form;
    const onSubmit = () => addNow.current();
    form?.addEventListener("submit", onSubmit);
    return () => form?.removeEventListener("submit", onSubmit);
  }, []);
  return (
    <div className="flex flex-col gap-1.5" data-testid={`chips-${name}`}>
      <label htmlFor={`${id}-draft`} className="text-sm font-medium text-graphite-900">
        {label}
      </label>
      <p id={`${id}-hint`} className="text-xs text-graphite-500">
        {hint}
      </p>
      <ul className="flex flex-wrap gap-2" aria-label={label}>
        {values.length === 0 && <li className="text-xs text-graphite-500">{S.noneYet}</li>}
        {values.map((v) => (
          <li key={v} className="flex min-h-11 items-center gap-1 rounded-full animate-pop bg-hue-soft py-0 pl-4 pr-0 text-sm font-semibold text-hue-ink">
            <span className="break-words">{v}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(values.filter((x) => x !== v))}
              aria-label={S.removeClaim(v)}
              className="flex h-11 w-11 items-center justify-center rounded-full text-graphite-700 hover:bg-white disabled:opacity-50"
            >
              <Icon name="close" size="sm" />
            </button>
            <input type="hidden" name={name} value={v} />
          </li>
        ))}
      </ul>
      {waiting && <input type="hidden" name={name} value={pending} />}
      <div className="flex gap-2">
        <input
          ref={box}
          id={`${id}-draft`}
          type="text"
          value={draft}
          maxLength={maxLength}
          disabled={disabled || full}
          placeholder={S.claimPlaceholder}
          aria-describedby={`${id}-hint`}
          className={inputClass(!!error)}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" onClick={add} disabled={disabled || full || !draft.trim()} className={buttonClass("secondary")}>
          <Icon name="add" size="sm" /> {S.add}
        </button>
      </div>
      {full && <p className="text-xs text-graphite-500">{S.limitReached(max)}</p>}
      {error && (
        <p className="text-xs font-medium text-danger-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
