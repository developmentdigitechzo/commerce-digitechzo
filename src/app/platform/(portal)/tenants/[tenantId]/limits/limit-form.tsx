"use client";

import { useActionState } from "react";
import { platformSetLimitAction } from "@/server/actions/platform";
import { Alert, buttonClass, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function LimitForm({
  tenantId,
  limitKey,
  label,
  min,
  max,
  limit,
  warnPct,
}: {
  tenantId: string;
  limitKey: string;
  label: string;
  min: number;
  max: number;
  limit: number | null;
  warnPct: number | null;
}) {
  const [state, action] = useActionState(platformSetLimitAction, { ok: false });
  const id = (n: string) => `${limitKey}-${n}`;
  return (
    <form action={action} className="flex flex-col gap-3" aria-label={`Edit ${label} limit`}>
      <input type="hidden" name="tenantId" value={tenantId} />
      <input type="hidden" name="limitKey" value={limitKey} />
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id("value")} className="text-sm font-medium text-graphite-900">Limit</label>
          <input id={id("value")} name="value" inputMode="numeric" defaultValue={limit ?? ""} placeholder="Unlimited" aria-invalid={state.fieldErrors?.value ? true : undefined} className={inputClass(Boolean(state.fieldErrors?.value))} />
          <p className="text-[0.8125rem] leading-5 text-graphite-500">{state.fieldErrors?.value ?? `Whole number from ${min.toLocaleString("en-US")} to ${max.toLocaleString("en-US")}.`}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id("warn")} className="text-sm font-medium text-graphite-900">Warn at (percent used)</label>
          <input id={id("warn")} name="warnPct" inputMode="numeric" defaultValue={warnPct ?? ""} aria-invalid={state.fieldErrors?.warnPct ? true : undefined} className={inputClass(Boolean(state.fieldErrors?.warnPct))} />
          <p className="text-[0.8125rem] leading-5 text-graphite-500">{state.fieldErrors?.warnPct ?? "1 to 100. Leave empty to warn only when the limit is reached."}</p>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("reason")} className="text-sm font-medium text-graphite-900">Reason (kept in the staff change log)</label>
        <textarea id={id("reason")} name="reason" rows={2} maxLength={500} required aria-invalid={state.fieldErrors?.reason ? true : undefined} className={inputClass(Boolean(state.fieldErrors?.reason))} />
        <p className="text-[0.8125rem] leading-5 text-graphite-500">{state.fieldErrors?.reason ?? "Required, 3 to 500 characters. Merchants do not see it."}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <SubmitButton pendingLabel="Saving…">Save limit</SubmitButton>
        {limit !== null && (
          <button type="submit" name="mode" value="remove" className={buttonClass("secondary")}>
            Remove limit (unlimited)
          </button>
        )}
      </div>
    </form>
  );
}
