"use client";

import { saveCommerceSettingsAction } from "@/server/actions/orders";
import { Alert, Field, Input, StickyActions, inputClass } from "@/components/ui";
import { Panel, PickTick, pickClass } from "@/components/studio/panel";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";

/** Money and rates are the point of this page, so they are set large. */
const bigNumber = (invalid: boolean) => `${inputClass(invalid)} !min-h-14 !text-2xl font-bold tracking-[-0.03em] tabular`;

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
  const [state, form, saves] = useKeptForm(saveCommerceSettingsAction);
  const fe = state.fieldErrors ?? {};
  const v = state.values;
  const text = (k: keyof SettingsFormValues, key: string) => (v ? (v[key] ?? "") : String(initial[k] ?? ""));
  const checked = (k: "taxInclusive" | "codEnabled" | "onlinePaymentEnabled") => (v ? v[k] === "on" : initial[k]);
  return (
    <form {...form} className="flex flex-col gap-6" noValidate data-testid="settings-form">
      <input type="hidden" name="storeId" value={storeId} />
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      {!canEdit && <Alert tone="info">Your role can view these settings but not change them.</Alert>}

      <Panel hue="green" scene="money" legend side disabled={!canEdit} title="Ways to pay" note="Turn on only what you can really take.">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={`${pickClass} flex min-h-11 items-start gap-3 p-4 text-sm`}>
            <PickTick />
            <input type="checkbox" name="codEnabled" defaultChecked={checked("codEnabled")} className="mt-0.5 h-6 w-6 shrink-0 accent-navy-900" />
            <span>
              <span className="block text-base font-bold leading-6 text-navy-900">Cash on delivery</span>
              <span className="mt-1 block text-[0.8125rem] leading-5 text-graphite-700">Customers pay in cash when the order arrives. You mark the cash as collected on the order.</span>
            </span>
          </label>
          <label className={`${pickClass} flex min-h-11 items-start gap-3 p-4 text-sm`}>
            <PickTick />
            <input type="checkbox" name="onlinePaymentEnabled" defaultChecked={checked("onlinePaymentEnabled")} disabled={!onlineAvailable} className="mt-0.5 h-6 w-6 shrink-0 accent-navy-900" />
            <span>
              <span className="block text-base font-bold leading-6 text-navy-900">
                Online payment <span className="ml-1 inline-block rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-graphite-700 ring-1 ring-graphite-300">{onlineAvailable ? "Test provider (development only)" : "Planned"}</span>
              </span>
              <span className="mt-1 block text-[0.8125rem] leading-5 text-graphite-700">
                {onlineAvailable
                  ? "A fake test provider is active in development. No real money moves."
                  : "Not available: no payment provider is connected yet. Card, UPI and wallets need a provider your team approves first."}
              </span>
            </span>
          </label>
        </div>
        {fe.onlinePaymentEnabled && <p className="mt-2 text-xs font-medium text-danger-700" role="alert">{fe.onlinePaymentEnabled}</p>}
        <div className="mt-5 max-w-sm">
          <Field
            label="Hold unpaid online orders for (minutes)"
            name="unpaidExpiryMinutes"
            error={fe.unpaidExpiryMinutes}
            hint={`Online orders still unpaid after this long are cancelled and their stock is released. Empty = ${defaultExpiryMinutes} minutes. Cash on delivery is never cancelled this way.`}
          >
            <Input name="unpaidExpiryMinutes" inputMode="numeric" defaultValue={text("unpaidExpiryMinutes", "unpaidExpiryMinutes")} invalid={!!fe.unpaidExpiryMinutes} className={bigNumber(!!fe.unpaidExpiryMinutes)} />
          </Field>
        </div>
      </Panel>

      <Panel hue="marigold" scene="delivery" legend side disabled={!canEdit} title={`Shipping (${currency})`} note="What a delivery costs your customer.">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Flat shipping fee" name="shippingFlat" error={fe.shippingFlat} hint="Charged on every order while you have no delivery zones. Enter 0 for free shipping. Once you add zones under Delivery, zones decide instead.">
            <Input name="shippingFlat" inputMode="decimal" defaultValue={text("shippingFlat", "shippingFlat")} invalid={!!fe.shippingFlat} className={bigNumber(!!fe.shippingFlat)} />
          </Field>
          <Field label="Free shipping over (optional)" name="freeShippingOver" error={fe.freeShippingOver} hint="Orders at or above this subtotal ship free. Leave empty for no threshold.">
            <Input name="freeShippingOver" inputMode="decimal" defaultValue={text("freeShippingOver", "freeShippingOver")} invalid={!!fe.freeShippingOver} className={bigNumber(!!fe.freeShippingOver)} />
          </Field>
        </div>
      </Panel>

      <Panel hue="sky" scene="count" legend side disabled={!canEdit} title="Tax" note="You are responsible for the rate.">
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Field label="Tax rate (%)" name="taxPercent" error={fe.taxPercent} hint="Default rate. Enter 0 if you do not charge tax. GST, regional rates and invoice details are under Tax, invoices, returns.">
            <Input name="taxPercent" inputMode="decimal" defaultValue={text("taxPercent", "taxPercent")} invalid={!!fe.taxPercent} className={bigNumber(!!fe.taxPercent)} />
          </Field>
          <label className={`${pickClass} flex min-h-11 items-start gap-3 p-4 text-sm`}>
            <PickTick />
            <input type="checkbox" name="taxInclusive" defaultChecked={checked("taxInclusive")} className="mt-0.5 h-6 w-6 shrink-0 accent-navy-900" />
            <span>
              <span className="block text-base font-bold leading-6 text-navy-900">Prices already include tax</span>
              <span className="mt-1 block text-[0.8125rem] leading-5 text-graphite-700">When on, tax is shown but not added on top of the price.</span>
            </span>
          </label>
        </div>
      </Panel>

      <fieldset disabled={!canEdit} className="hue-coral min-w-0">
        <legend className="sr-only">Review</legend>
        <label className={`${pickClass} flex min-h-11 items-start gap-4 border-2 border-dashed border-hue p-5 text-sm`}>
          <PickTick />
          <input key={saves} type="checkbox" name="reviewed" defaultChecked={false} className="mt-0.5 h-7 w-7 shrink-0 accent-navy-900" data-testid="reviewed-checkbox" />
          <span>
            <span className="block text-lg font-bold leading-6 tracking-[-0.015em] text-navy-900">I have reviewed shipping and tax for this store</span>
            <span className="mt-1 block text-sm leading-5 text-graphite-700">
              {initial.reviewedAt ? `Last confirmed ${initial.reviewedAt}. Tick again to confirm after changes.` : "Needed before the store can be published. Zero shipping and zero tax are valid choices if that is what you intend."}
            </span>
          </span>
        </label>
      </fieldset>

      {canEdit && (
        <StickyActions className="max-md:!-mx-4 max-md:!px-4">
          <SubmitButton pendingLabel="Saving…">Save checkout settings</SubmitButton>
        </StickyActions>
      )}
    </form>
  );
}
