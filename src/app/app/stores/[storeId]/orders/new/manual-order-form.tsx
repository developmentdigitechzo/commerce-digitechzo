"use client";

import { useState } from "react";
import { createManualOrderAction } from "@/server/actions/commerce";
import { Alert, Field, Input, Select, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { ProductPicture, commerceCss as css } from "@/components/commerce/pieces";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";
import { indiaStates } from "@/lib/india-states";
import { countryOptions } from "@/lib/locale-options";
import { formatMinor } from "@/lib/money";

const ROWS = 8;
const BOX = "min-w-0 rounded-[var(--radius-card)] border border-graphite-200 bg-white p-4 shadow-e1 sm:p-5";

function Legend({ icon, children }: { icon: IconName; children: string }) {
  return (
    <legend className="float-left mb-4 flex w-full items-center gap-2.5 text-[1.0625rem] font-bold text-navy-900">
      <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-xl bg-hue-soft text-hue-ink"><Icon name={icon} /></span>
      {children}
    </legend>
  );
}

/**
 * Staff-entered order. The form only sends item ids, quantities and the customer's details: the server
 * prices the order with the same rules as the storefront (catalogue prices, coupon, delivery, tax, stock).
 */
export function ManualOrderForm({
  storeId,
  currency,
  defaultCountry,
  items,
  pickupEnabled,
  idempotencyKey,
}: {
  pickupEnabled: boolean;
  storeId: string;
  currency: string;
  defaultCountry: string;
  items: { variantId: string; label: string; unitPriceMinor: number }[];
  /** Made once per page load on the server: a double submit creates one order. */
  idempotencyKey: string;
}) {
  const [state, form] = useKeptForm(createManualOrderAction, { lost: "We could not reach the server. Check your connection and press Create order again: it never makes the same order twice." });
  const v = state.values ?? {};
  const fe = state.fieldErrors ?? {};
  const [country, setCountry] = useState(v.country || defaultCountry);
  const [pickup, setPickup] = useState(pickupEnabled && v.shippingOptionId === "pickup");
  const [rows, setRows] = useState(() => Math.max(1, Array.from({ length: ROWS }, (_, i) => (v[`variant-${i}`] ? i + 1 : 0)).reduce((a, b) => Math.max(a, b), 0)));
  // What was picked, for the slip only. The server prices the order; this is the plain item sum.
  const [picked, setPicked] = useState<Record<number, { id: string; qty: string }>>(() =>
    Object.fromEntries(Array.from({ length: ROWS }, (_, i) => [i, { id: v[`variant-${i}`] ?? "", qty: v[`qty-${i}`] ?? "1" }])),
  );
  const byId = new Map(items.map((i) => [i.variantId, i]));
  const lines = Array.from({ length: rows }, (_, i) => ({ item: byId.get(picked[i]?.id ?? ""), qty: Number.parseInt(picked[i]?.qty ?? "", 10) || 0 }))
    .flatMap((l) => (l.item && l.qty > 0 ? [{ item: l.item, qty: l.qty }] : []));
  const sum = lines.reduce((n, l) => n + l.item.unitPriceMinor * l.qty, 0);
  return (
    <form {...form} className="grid gap-5 lg:grid-cols-[1fr_20rem] lg:items-start" noValidate data-testid="manual-order-form">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <div className="flex min-w-0 flex-col gap-5">

      <fieldset className={BOX}>
        <Legend icon="orders">Items</Legend>
        <div className="clear-both flex flex-col gap-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="grid animate-rise-in grid-cols-[3rem_1fr_4.5rem] items-center gap-2">
            {byId.get(picked[i]?.id ?? "") ? <ProductPicture key={picked[i]!.id} name={byId.get(picked[i]!.id)!.label} className="h-12 w-12 animate-pop rounded-2xl" /> : <span aria-hidden="true" className="h-12 w-12 rounded-2xl border-2 border-dashed border-graphite-300" />}
            <div className="min-w-0">
              <label htmlFor={`variant-${i}`} className="sr-only">Item {i + 1}</label>
              <Select name={`variant-${i}`} invalid={i === 0 && !!fe.lines} defaultValue={v[`variant-${i}`] ?? ""} onChange={(e) => setPicked((p) => ({ ...p, [i]: { id: e.target.value, qty: p[i]?.qty ?? "1" } }))}>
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
              <Input name={`qty-${i}`} inputMode="numeric" defaultValue={v[`qty-${i}`] ?? "1"} onChange={(e) => setPicked((p) => ({ ...p, [i]: { id: p[i]?.id ?? "", qty: e.target.value } }))} invalid={!!fe[`qty-${i}`]} aria-label={`Quantity for item ${i + 1}`} />
            </div>
            {fe[`qty-${i}`] && <p className="col-span-3 text-xs font-medium text-danger-700" role="alert">{fe[`qty-${i}`]}</p>}
          </div>
        ))}
        {rows < ROWS && (
          <div>
            <button type="button" onClick={() => setRows((n) => Math.min(ROWS, n + 1))} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-hue-soft px-4 text-sm font-semibold text-hue-ink transition-transform duration-200 ease-spring active:scale-95">
              <Icon name="add" size="sm" /> Add another item
            </button>
          </div>
        )}
        {fe.lines && <p className="text-xs font-medium text-danger-700" role="alert">{fe.lines}</p>}
        </div>
      </fieldset>

      <fieldset className={BOX}>
        <Legend icon="customers">Customer</Legend>
        <div className="clear-both grid gap-4 sm:grid-cols-2">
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
        </div>
      </fieldset>

      {pickupEnabled && (
        <label className={cx(BOX, "flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-navy-900")}>
          <input type="checkbox" name="shippingOptionId" value="pickup" checked={pickup} onChange={(e) => setPickup(e.target.checked)} className="h-5 w-5 accent-accent-700" />
          The customer collects it from the store (no address needed)
        </label>
      )}
      <fieldset className={BOX} hidden={pickup}>
        <Legend icon="address">Delivery address</Legend>
        <div className="clear-both grid gap-4 sm:grid-cols-2">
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
        </div>
      </fieldset>

      <fieldset className={BOX}>
        <Legend icon="discounts">Extras</Legend>
        <div className="clear-both grid gap-4 sm:grid-cols-2">
        <Field label="Discount code (optional)" name="couponCode" error={fe.couponCode} hint="Checked with the same rules as the storefront. A code that does not apply stops the order.">
          <Input name="couponCode" defaultValue={v.couponCode} maxLength={32} autoCapitalize="characters" invalid={!!fe.couponCode} />
        </Field>
        <p className="self-end text-sm text-graphite-700">
          {pickup ? "No delivery charge is added." : "Delivery uses the lowest-priced method your settings allow for this address."} Payment is recorded as &quot;to be collected&quot;: mark the cash as collected on the order when you receive it.
        </p>
        </div>
      </fieldset>

      </div>
      <div className="lg:sticky lg:top-24">
        <div className="drop-shadow-[0_6px_14px_rgb(11_27_51/0.14)]">
          <div className={cx(css.receipt, "rounded-t-[var(--radius-card)] bg-white p-5")}>
            <h2 className="font-bold text-navy-900">Order slip</h2>
            {lines.length === 0 ? (
              <p className="mt-2 text-sm text-graphite-700">Pick an item and it lands here.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-2 text-sm">
                {lines.map((l, n) => (
                  <li key={n} className="flex animate-rise-in justify-between gap-3">
                    <span className="min-w-0 break-words text-graphite-900">{l.item.label} × {l.qty}</span>
                    <span className="shrink-0 font-semibold tabular">{formatMinor(l.item.unitPriceMinor * l.qty, currency)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="my-4 border-t-2 border-dashed border-graphite-300" />
            <p className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-graphite-700">Items only</span>
              <span key={sum} className={cx(css.bump, "text-2xl font-extrabold tracking-[-0.03em] text-navy-900 tabular")}>{formatMinor(sum, currency)}</span>
            </p>
            <p className="mb-4 mt-2 text-xs text-graphite-700">Prices, discount, delivery and tax are worked out when you create the order, and stock is taken straight away. You see the totals on the order page.</p>
            {state.message && <div className="mb-3"><Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert></div>}
            <SubmitButton pendingLabel="Creating order…" className="min-h-14 w-full rounded-2xl !text-base !font-bold">Create order</SubmitButton>
          </div>
        </div>
      </div>
    </form>
  );
}
