"use client";

import { useActionState, useState } from "react";
import { createManualOrderAction } from "@/server/actions/commerce";
import { Alert, Field, Input, Select } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { indiaStates } from "@/lib/india-states";
import { countryOptions } from "@/lib/locale-options";
import { formatMinor } from "@/lib/money";

const ROWS = 8;

/**
 * Staff-entered order. The form only sends item ids, quantities and the customer's details: the server
 * prices the order with the same rules as the storefront (catalogue prices, coupon, delivery, tax, stock).
 */
export function ManualOrderForm({
  storeId,
  currency,
  defaultCountry,
  items,
  idempotencyKey,
}: {
  storeId: string;
  currency: string;
  defaultCountry: string;
  items: { variantId: string; label: string; unitPriceMinor: number }[];
  /** Made once per page load on the server: a double submit creates one order. */
  idempotencyKey: string;
}) {
  const [state, action] = useActionState(createManualOrderAction, { ok: false });
  const v = state.values ?? {};
  const fe = state.fieldErrors ?? {};
  const [country, setCountry] = useState(v.country || defaultCountry);
  const [rows, setRows] = useState(() => Math.max(1, Array.from({ length: ROWS }, (_, i) => (v[`variant-${i}`] ? i + 1 : 0)).reduce((a, b) => Math.max(a, b), 0)));
  return (
    <form action={action} className="flex flex-col gap-6" noValidate data-testid="manual-order-form">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold text-navy-900">Items</legend>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="grid grid-cols-[1fr_5.5rem] gap-2">
            <div>
              <label htmlFor={`variant-${i}`} className="sr-only">Item {i + 1}</label>
              <Select name={`variant-${i}`} defaultValue={v[`variant-${i}`] ?? ""}>
                <option value="">{i === 0 ? "Choose an item" : "No item"}</option>
                {items.map((it) => (
                  <option key={it.variantId} value={it.variantId}>
                    {it.label} · {formatMinor(it.unitPriceMinor, currency)}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label htmlFor={`qty-${i}`} className="sr-only">Quantity for item {i + 1}</label>
              <Input name={`qty-${i}`} inputMode="numeric" defaultValue={v[`qty-${i}`] ?? "1"} invalid={!!fe[`qty-${i}`]} aria-label={`Quantity for item ${i + 1}`} />
            </div>
            {fe[`qty-${i}`] && <p className="col-span-2 text-xs font-medium text-danger-700" role="alert">{fe[`qty-${i}`]}</p>}
          </div>
        ))}
        {rows < ROWS && (
          <div>
            <button type="button" onClick={() => setRows((n) => Math.min(ROWS, n + 1))} className="inline-flex min-h-11 items-center text-sm font-medium text-accent-700 underline md:min-h-8">
              Add another item
            </button>
          </div>
        )}
        {fe.lines && <p className="text-xs font-medium text-danger-700" role="alert">{fe.lines}</p>}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold text-navy-900">Customer</legend>
        <div className="sm:col-span-2">
          <Field label="Full name" name="name" error={fe["customer.name"]}>
            <Input name="name" defaultValue={v.name} maxLength={100} invalid={!!fe["customer.name"]} />
          </Field>
        </div>
        <Field label="Phone" name="phone" error={fe["customer.phone"]} hint="Phone or email is required.">
          <Input name="phone" type="tel" inputMode="tel" defaultValue={v.phone} maxLength={40} invalid={!!fe["customer.phone"]} />
        </Field>
        <Field label="Email" name="email" error={fe["customer.email"]}>
          <Input name="email" type="email" defaultValue={v.email} maxLength={254} invalid={!!fe["customer.email"]} />
        </Field>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold text-navy-900">Delivery address</legend>
        <div className="sm:col-span-2">
          <Field label="Address line 1" name="line1" error={fe["shippingAddress.line1"]}>
            <Input name="line1" defaultValue={v.line1} maxLength={200} invalid={!!fe["shippingAddress.line1"]} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Address line 2 (optional)" name="line2" error={fe["shippingAddress.line2"]}>
            <Input name="line2" defaultValue={v.line2} maxLength={200} />
          </Field>
        </div>
        <Field label="City" name="city" error={fe["shippingAddress.city"]}>
          <Input name="city" defaultValue={v.city} maxLength={100} invalid={!!fe["shippingAddress.city"]} />
        </Field>
        {country === "IN" ? (
          <Field label="State" name="stateCode" error={fe["shippingAddress.state"]}>
            <Select name="stateCode" defaultValue={v.stateCode ?? ""} invalid={!!fe["shippingAddress.state"]}>
              <option value="">Choose a state</option>
              {indiaStates.map((s) => (
                <option key={s.code} value={s.code}>{s.name}</option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label="State / region (optional)" name="state" error={fe["shippingAddress.state"]}>
            <Input name="state" defaultValue={v.state} maxLength={100} />
          </Field>
        )}
        <Field label="Postal code" name="postalCode" error={fe["shippingAddress.postalCode"]}>
          <Input name="postalCode" defaultValue={v.postalCode} maxLength={20} invalid={!!fe["shippingAddress.postalCode"]} />
        </Field>
        <Field label="Country" name="country" error={fe["shippingAddress.country"]}>
          <Select name="country" value={country} onChange={(e) => setCountry(e.target.value)}>
            {countryOptions.map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </Select>
        </Field>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold text-navy-900">Extras</legend>
        <Field label="Discount code (optional)" name="couponCode" error={fe.couponCode} hint="Checked with the same rules as the storefront. A code that does not apply stops the order.">
          <Input name="couponCode" defaultValue={v.couponCode} maxLength={32} autoCapitalize="characters" invalid={!!fe.couponCode} />
        </Field>
        <p className="self-end text-sm text-graphite-700">
          Delivery uses the lowest-priced method your settings allow for this address. Payment is recorded as &quot;to be collected&quot;: mark the cash as collected on the order when you receive it.
        </p>
      </fieldset>

      <div>
        <SubmitButton pendingLabel="Creating order…">Create order</SubmitButton>
        <p className="mt-2 text-xs text-graphite-500">Prices, discount, delivery and tax are worked out when you create the order, and stock is taken straight away. You see the totals on the order page.</p>
      </div>
    </form>
  );
}
