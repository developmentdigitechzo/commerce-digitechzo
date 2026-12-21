import { deleteShippingRateAction, deleteShippingZoneAction, savePickupAction, saveShippingRateAction, saveShippingZoneAction } from "@/server/actions/commerce";
import { getCommerceSettings } from "@/server/modules/order-settings";
import { listShippingZones, type ZoneWithRates } from "@/server/modules/shipping";
import type { ShippingRate } from "@/server/db/schema";
import { can } from "@/server/tenancy/permissions";
import { ACheck, AError, AField, ASelect, ATextarea, ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Card, PageHeader, SectionTitle } from "@/components/ui";
import { indiaStates } from "@/lib/india-states";
import { countryOptions } from "@/lib/locale-options";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { CommerceTabs, Pill, loadCommercePage } from "../commerce-shared";

export const metadata = { title: "Delivery" };

const countryName = (code: string) => countryOptions.find((c) => c.code === code)?.name ?? code;

export default async function ShippingPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const page = await loadCommercePage(storeId, "Delivery", "orders.read");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, crumbs, currency } = page;
  const canManage = can(ctx.role, "commerce.manage");
  const [zones, settings] = await Promise.all([listShippingZones(db, ctx, store.id), getCommerceSettings(db, ctx, store.id)]);
  const active = zones.filter((z) => z.enabled);
  const usable = active.filter((z) => z.rates.some((r) => r.enabled));
  return (
    <>
      <PageHeader breadcrumb={crumbs} title="Delivery" description="Where you deliver and what it costs. You enter every fee and every delivery estimate; nothing is filled in for you." />
      <CommerceTabs storeId={store.id} current="shipping" />
      <div className="mb-5" data-testid="shipping-state">
        {active.length === 0 ? (
          <Alert tone="info" title="No delivery zones">
            Checkout charges your store-wide flat fee ({settings.shippingFlatMinor === 0 ? "currently no charge" : formatMinor(settings.shippingFlatMinor, currency)}) for every address, set under Payments and basics. Add a zone to
            charge by place; from then on only addresses inside a zone can order.
          </Alert>
        ) : usable.length < active.length ? (
          <Alert tone="warning" title="A zone has no active rate">Shoppers in a zone without an active rate are told the store does not deliver to them yet.</Alert>
        ) : (
          <Alert tone="success">Zones decide delivery. Addresses outside every zone are told the store does not deliver there yet.</Alert>
        )}
      </div>
      {!canManage && <p className="mb-4 text-sm text-graphite-700">Your role can view delivery settings but not change them.</p>}
      <div className="flex flex-col gap-5" data-testid="zone-list">
        {zones.map((z) => (
          <ZoneCard key={z.id} zone={z} storeId={store.id} currency={currency} canManage={canManage} />
        ))}
      </div>
      {canManage && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2 lg:items-start">
          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="settings">Add a delivery zone</SectionTitle></div>
            <div className="px-4 py-4">
              <ZoneForm storeId={store.id} defaultCountry={store.country ?? "IN"} />
            </div>
          </Card>
          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="stores">Store pickup</SectionTitle></div>
            <div className="px-4 py-4">
              <ActionForm action={savePickupAction} testId="pickup-form">
                <input type="hidden" name="storeId" value={store.id} />
                <ACheck name="pickupEnabled" label="Let shoppers collect from the store" hint="Offered at checkout for every address, at no charge." defaultChecked={settings.pickupEnabled} />
                <ATextarea label="Pickup instructions (optional)" name="pickupInstructions" defaultValue={settings.pickupInstructions ?? ""} maxLength={300} hint="Shown to the shopper, for example the address and opening hours." />
                <div><SubmitButton variant="secondary" pendingLabel="Saving…">Save pickup</SubmitButton></div>
              </ActionForm>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}

function ZoneForm({ storeId, zone, defaultCountry }: { storeId: string; zone?: ZoneWithRates; defaultCountry: string }) {
  const id = zone?.id ?? "new";
  return (
    <ActionForm action={saveShippingZoneAction} testId={zone ? undefined : "zone-form"} resetOnSuccess={!zone}>
      <input type="hidden" name="storeId" value={storeId} />
      {zone && <input type="hidden" name="zoneId" value={zone.id} />}
      <AField label="Zone name" name="name" defaultValue={zone?.name ?? ""} maxLength={80} hint="Only you see this, for example South India or Rest of the world." />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`countries-${id}`} className="text-sm font-medium text-graphite-900">Countries</label>
        <select id={`countries-${id}`} name="countries" multiple size={5} defaultValue={zone?.countries ?? [defaultCountry]} className="w-full rounded-md border border-graphite-400 bg-white px-2 py-1 text-base md:text-sm" data-testid={zone ? undefined : "zone-countries"}>
          {countryOptions.map((c) => (
            <option key={c.code} value={c.code}>{c.name}</option>
          ))}
        </select>
        <p className="text-xs text-graphite-500">Hold Ctrl or Cmd to choose more than one on a computer.</p>
        <AError errorKey="countries" />
      </div>
      <details className="rounded-md border border-graphite-200 p-3" open={Boolean(zone && (zone.states.length > 0 || zone.postalPrefixes.length > 0))}>
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-graphite-900 md:min-h-8">Narrow to states or postal codes (optional)</summary>
        <fieldset className="mt-2">
          <legend className="text-sm font-medium text-graphite-900">Indian states (zone must be India only)</legend>
          <div className="mt-1 grid max-h-56 grid-cols-1 overflow-y-auto sm:grid-cols-2">
            {indiaStates.map((s) => (
              <label key={s.code} className="flex min-h-11 items-center gap-2 text-sm md:min-h-8">
                <input type="checkbox" name="states" value={s.code} defaultChecked={zone?.states.includes(s.code)} className="h-5 w-5" /> {s.name}
              </label>
            ))}
          </div>
          <AError errorKey="states" />
        </fieldset>
        <div className="mt-3">
          <ATextarea
            label="Postal code beginnings"
            name="postalPrefixes"
            errorKey="postalPrefixes"
            defaultValue={zone?.postalPrefixes.join(", ") ?? ""}
            rows={2}
            hint="Separate with commas. 600 covers every code that starts with 600. Needs a zone with exactly one country."
          />
        </div>
      </details>
      <ACheck name="enabled" label="Zone is on" defaultChecked={zone?.enabled ?? true} />
      <div><SubmitButton variant={zone ? "secondary" : "primary"} pendingLabel="Saving…">{zone ? "Save zone" : "Add zone"}</SubmitButton></div>
    </ActionForm>
  );
}

function RateForm({ storeId, zoneId, currency, rate }: { storeId: string; zoneId: string; currency: string; rate?: ShippingRate }) {
  return (
    <ActionForm action={saveShippingRateAction} testId={rate ? undefined : "rate-form"} resetOnSuccess={!rate}>
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="zoneId" value={zoneId} />
      {rate && <input type="hidden" name="rateId" value={rate.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <AField label="Name shoppers see" name="name" defaultValue={rate?.name ?? ""} maxLength={80} />
        <ASelect label="How it is priced" name="type" defaultValue={rate?.type ?? "flat"}>
          <option value="flat">One price (with optional free delivery over an amount)</option>
          <option value="weight">By parcel weight</option>
        </ASelect>
        <AField label={`Price (${currency})`} name="price" errorKey="priceMinor" defaultValue={rate && rate.type === "flat" ? minorToMajorString(rate.priceMinor, currency) : ""} inputMode="decimal" hint="For one-price rates. Empty or 0 = no charge." />
        <AField
          label={`Free over (${currency}, optional)`}
          name="freeOver"
          errorKey="freeOverMinor"
         
          defaultValue={rate?.freeOverMinor != null ? minorToMajorString(rate.freeOverMinor, currency) : ""}
          inputMode="decimal"
          hint="Goods value after any discount code."
        />
      </div>
      <ATextarea
        label="Weight tiers (for rates priced by weight)"
        name="tiers"
        errorKey="weightTiers"
        defaultValue={rate?.weightTiers.map((t) => `${t.uptoGrams} ${minorToMajorString(t.priceMinor, currency)}`).join("\n") ?? ""}
        rows={3}
        hint="One per line: parcel weight up to (grams), a space, then the price. Example: 500 49. A cart heavier than your last tier, or with an item that has no weight, is not offered this rate."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <AField label={`Extra for cash on delivery (${currency}, optional)`} name="codFee" errorKey="codFeeMinor" defaultValue={rate && rate.codFeeMinor > 0 ? minorToMajorString(rate.codFeeMinor, currency) : ""} inputMode="decimal" />
        <AField label="Delivery estimate (optional)" name="etaText" defaultValue={rate?.etaText ?? ""} maxLength={80} hint="Your own words, for example 3 to 5 working days. Shown exactly as typed." />
      </div>
      <ACheck name="enabled" label="Rate is on" defaultChecked={rate?.enabled ?? true} />
      <div><SubmitButton variant="secondary" pendingLabel="Saving…">{rate ? "Save rate" : "Add rate"}</SubmitButton></div>
    </ActionForm>
  );
}

function ZoneCard({ zone, storeId, currency, canManage }: { zone: ZoneWithRates; storeId: string; currency: string; canManage: boolean }) {
  const where = [
    zone.countries.map(countryName).join(", "),
    zone.states.length > 0 ? `${zone.states.length} state${zone.states.length === 1 ? "" : "s"}` : null,
    zone.postalPrefixes.length > 0 ? `postal codes starting ${zone.postalPrefixes.slice(0, 6).join(", ")}${zone.postalPrefixes.length > 6 ? "…" : ""}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3" data-testid="zone-card">
        <div>
          <h2 className="font-semibold text-navy-900">
            {zone.name} <Pill tone={zone.enabled ? "on" : "off"}>{zone.enabled ? "On" : "Off"}</Pill>
          </h2>
          <p className="text-sm text-graphite-700">{where}</p>
        </div>
      </div>
      <ul className="divide-y divide-graphite-100" data-testid="rate-list">
        {zone.rates.length === 0 && <li className="px-4 py-3 text-sm text-graphite-700">No rates yet. Shoppers in this zone cannot check out until you add one.</li>}
        {zone.rates.map((r) => (
          <li key={r.id} className="px-4 py-3 text-sm" data-testid="rate-row">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-medium text-graphite-900">{r.name}</span> <Pill tone={r.enabled ? "on" : "off"}>{r.enabled ? "On" : "Off"}</Pill>
                <span className="block text-graphite-700">
                  {r.type === "weight"
                    ? r.weightTiers.map((t) => `up to ${t.uptoGrams} g: ${formatMinor(t.priceMinor, currency)}`).join("; ")
                    : `${r.priceMinor === 0 ? "No charge" : formatMinor(r.priceMinor, currency)}${r.freeOverMinor != null ? `, free over ${formatMinor(r.freeOverMinor, currency)}` : ""}`}
                  {r.codFeeMinor > 0 ? ` · cash on delivery +${formatMinor(r.codFeeMinor, currency)}` : ""}
                  {r.etaText ? ` · ${r.etaText}` : ""}
                </span>
              </span>
            </div>
            {canManage && (
              <details className="mt-2 rounded-md border border-graphite-200 p-3">
                <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-graphite-900 md:min-h-8">Edit or delete this rate</summary>
                <div className="mt-2 flex flex-col gap-4">
                  <RateForm storeId={storeId} zoneId={zone.id} currency={currency} rate={r} />
                  <ActionForm action={deleteShippingRateAction}>
                    <input type="hidden" name="storeId" value={storeId} />
                    <input type="hidden" name="rateId" value={r.id} />
                    <div><SubmitButton variant="danger" size="sm" pendingLabel="Deleting…">Delete rate</SubmitButton></div>
                  </ActionForm>
                </div>
              </details>
            )}
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="flex flex-col gap-3 border-t border-graphite-200 px-4 py-4">
          <details open={zone.rates.length === 0} className="rounded-md border border-graphite-200 p-3">
            <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-graphite-900 md:min-h-8">Add a rate to {zone.name}</summary>
            <div className="mt-2"><RateForm storeId={storeId} zoneId={zone.id} currency={currency} /></div>
          </details>
          <details className="rounded-md border border-graphite-200 p-3">
            <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-graphite-900 md:min-h-8">Edit or delete this zone</summary>
            <div className="mt-2 flex flex-col gap-4">
              <ZoneForm storeId={storeId} zone={zone} defaultCountry="IN" />
              <ActionForm action={deleteShippingZoneAction}>
                <input type="hidden" name="storeId" value={storeId} />
                <input type="hidden" name="zoneId" value={zone.id} />
                <p className="text-xs text-graphite-500">Deleting a zone also deletes its rates. Orders already placed keep the delivery charge they were given.</p>
                <div><SubmitButton variant="danger" size="sm" pendingLabel="Deleting…">Delete zone</SubmitButton></div>
              </ActionForm>
            </div>
          </details>
        </div>
      )}
    </Card>
  );
}
