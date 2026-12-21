"use client";

import { useActionState } from "react";
import { saveCommerceSettingsAction } from "@/server/actions/orders";
import { Alert, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export interface SettingsFormValues {
  shippingFlat: string;
  freeShippingOver: string;
  taxPercent: string;
  taxInclusive: boolean;
  codEnabled: boolean;
  onlinePaymentEnabled: boolean;
  unpaidExpiryMinutes: string;
  reviewedAt: string | null;
}

export function SettingsForm({
  storeId,
  currency,
  initial,
  canEdit,
  onlineAvailable,
  defaultExpiryMinutes,
}: {
  storeId: string;
  currency: string;
  initial: SettingsFormValues;
  canEdit: boolean;
  /** True only when a payment provider exists (dev test provider today; never in production). */
  onlineAvailable: boolean;
  /** The platform default window, shown as a hint for the empty field. */
  defaultExpiryMinutes: number;
}) {
  const [state, action] = useActionState(saveCommerceSettingsAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  const v = state.values;
  const text = (k: keyof SettingsFormValues, key: string) => (v ? (v[key] ?? "") : String(initial[k] ?? ""));
  const checked = (k: "taxInclusive" | "codEnabled" | "onlinePaymentEnabled") => (v ? v[k] === "on" : initial[k]);
  return (
    <form action={action} className="flex flex-col gap-6" noValidate data-testid="settings-form">
      <input type="hidden" name="storeId" value={storeId} />
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      {!canEdit && <Alert tone="info">Your role can view these settings but not change them.</Alert>}

      <fieldset disabled={!canEdit} className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold text-navy-900">Ways to pay</legend>
        <label className="flex min-h-11 items-start gap-3 text-sm text-graphite-900">
          <input type="checkbox" name="codEnabled" defaultChecked={checked("codEnabled")} className="mt-0.5 h-5 w-5" />
          <span>
            <span className="block font-medium">Cash on delivery</span>
            <span className="block text-graphite-500">Customers pay in cash when the order arrives. You mark the cash as collected on the order.</span>
          </span>
        </label>
        <label className="flex min-h-11 items-start gap-3 text-sm text-graphite-900">
          <input type="checkbox" name="onlinePaymentEnabled" defaultChecked={checked("onlinePaymentEnabled")} disabled={!onlineAvailable} className="mt-0.5 h-5 w-5" />
          <span>
            <span className="block font-medium">
              Online payment <span className="ml-1 rounded border border-graphite-300 px-1.5 py-0.5 text-xs font-normal text-graphite-700">{onlineAvailable ? "Test provider (development only)" : "Planned"}</span>
            </span>
            <span className="block text-graphite-500">
              {onlineAvailable
                ? "A fake test provider is active in development. No real money moves."
                : "Not available: no payment provider is connected yet. Card, UPI and wallets need a provider your team approves first."}
            </span>
          </span>
        </label>
        {fe.onlinePaymentEnabled && <p className="text-xs font-medium text-danger-700" role="alert">{fe.onlinePaymentEnabled}</p>}
        <div className="max-w-xs">
          <Field
            label="Hold unpaid online orders for (minutes)"
            name="unpaidExpiryMinutes"
            error={fe.unpaidExpiryMinutes}
            hint={`Online orders still unpaid after this long are cancelled and their stock is released. Empty = ${defaultExpiryMinutes} minutes. Cash on delivery is never cancelled this way.`}
          >
            <Input name="unpaidExpiryMinutes" inputMode="numeric" defaultValue={text("unpaidExpiryMinutes", "unpaidExpiryMinutes")} invalid={!!fe.unpaidExpiryMinutes} />
          </Field>
        </div>
      </fieldset>

      <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold text-navy-900">Shipping ({currency})</legend>
        <Field label="Flat shipping fee" name="shippingFlat" error={fe.shippingFlat} hint="Charged on every order while you have no delivery zones. Enter 0 for free shipping. Once you add zones under Delivery, zones decide instead.">
          <Input name="shippingFlat" inputMode="decimal" defaultValue={text("shippingFlat", "shippingFlat")} invalid={!!fe.shippingFlat} />
        </Field>
        <Field label="Free shipping over (optional)" name="freeShippingOver" error={fe.freeShippingOver} hint="Orders at or above this subtotal ship free. Leave empty for no threshold.">
          <Input name="freeShippingOver" inputMode="decimal" defaultValue={text("freeShippingOver", "freeShippingOver")} invalid={!!fe.freeShippingOver} />
        </Field>
      </fieldset>

      <fieldset disabled={!canEdit} className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold text-navy-900">Tax</legend>
        <div className="max-w-xs">
          <Field label="Tax rate (%)" name="taxPercent" error={fe.taxPercent} hint="Default rate. Enter 0 if you do not charge tax. GST, regional rates and invoice details are under Tax, invoices, returns. You are responsible for the rate.">
            <Input name="taxPercent" inputMode="decimal" defaultValue={text("taxPercent", "taxPercent")} invalid={!!fe.taxPercent} />
          </Field>
        </div>
        <label className="flex min-h-11 items-start gap-3 text-sm text-graphite-900">
          <input type="checkbox" name="taxInclusive" defaultChecked={checked("taxInclusive")} className="mt-0.5 h-5 w-5" />
          <span>
            <span className="block font-medium">Prices already include tax</span>
            <span className="block text-graphite-500">When on, tax is shown but not added on top of the price.</span>
          </span>
        </label>
      </fieldset>

      <fieldset disabled={!canEdit} className="flex flex-col gap-2 rounded-md border border-graphite-200 p-4">
        <legend className="px-1 text-sm font-semibold text-navy-900">Review</legend>
        <label className="flex min-h-11 items-start gap-3 text-sm text-graphite-900">
          <input type="checkbox" name="reviewed" defaultChecked={false} className="mt-0.5 h-5 w-5" data-testid="reviewed-checkbox" />
          <span>
            <span className="block font-medium">I have reviewed shipping and tax for this store</span>
            <span className="block text-graphite-500">
              {initial.reviewedAt ? `Last confirmed ${initial.reviewedAt}. Tick again to confirm after changes.` : "Needed before the store can be published. Zero shipping and zero tax are valid choices if that is what you intend."}
            </span>
          </span>
        </label>
      </fieldset>

      {canEdit && (
        <div>
          <SubmitButton pendingLabel="Saving…">Save checkout settings</SubmitButton>
        </div>
      )}
    </form>
  );
}
