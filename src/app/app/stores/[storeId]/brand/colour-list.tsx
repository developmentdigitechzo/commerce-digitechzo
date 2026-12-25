"use client";

import { Icon } from "@/components/icons";
import { buttonClass, inputClass } from "@/components/ui";
import { HEX_COLOUR } from "@/lib/brand-profile";
import { S } from "./strings";

/** Native colour picker plus a hex text box per colour. The text box is the submitted value. */
export function ColourList({
  values,
  onChange,
  max,
  error,
  disabled,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  max: number;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2" data-testid="colour-list">
      <span className="text-sm font-medium text-graphite-900">{S.colours}</span>
      <p className="text-xs text-graphite-500">{S.coloursHint}</p>
      <ul className="flex flex-col gap-2">
        {values.map((v, i) => {
          const valid = HEX_COLOUR.test(v.trim());
          return (
            <li key={i} className="flex items-center gap-3">
              <input
                type="color"
                aria-label={S.colourPicker(i + 1)}
                value={valid ? v.trim().toLowerCase() : "#ffffff"}
                disabled={disabled}
                onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))}
                className="h-14 w-14 cursor-pointer rounded-full border-4 border-white bg-white p-0 shadow-e2 [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 disabled:opacity-50"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <input
                  type="text"
                  name="brandColours"
                  aria-label={S.colourHex(i + 1)}
                  aria-invalid={!valid || undefined}
                  value={v}
                  maxLength={7}
                  spellCheck={false}
                  disabled={disabled}
                  onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))}
                  className={`${inputClass(!valid)} font-mono`}
                />
                {!valid && (
                  <p className="text-xs font-medium text-danger-700" role="alert">
                    {S.colourInvalid}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(values.filter((_, j) => j !== i))}
                aria-label={S.removeColour(i + 1)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-graphite-700 hover:bg-graphite-50 disabled:opacity-50"
              >
                <Icon name="close" size="sm" />
              </button>
            </li>
          );
        })}
      </ul>
      <div>
        <button type="button" disabled={disabled || values.length >= max} onClick={() => onChange([...values, "#"])} className={buttonClass("secondary")}>
          <Icon name="add" size="sm" /> {S.addColour}
        </button>
      </div>
      {error && (
        <p className="text-xs font-medium text-danger-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
