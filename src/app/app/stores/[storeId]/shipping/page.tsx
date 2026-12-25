import { deleteShippingRateAction, deleteShippingZoneAction, savePickupAction, saveShippingRateAction, saveShippingZoneAction } from "@/server/actions/commerce";
import { getCommerceSettings } from "@/server/modules/order-settings";
import { listShippingZones, type ZoneWithRates } from "@/server/modules/shipping";
import type { ShippingRate } from "@/server/db/schema";
import { can } from "@/server/tenancy/permissions";
import { ACheck, AError, AField, ASelect, ATextarea, ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Alert, PageHeader, cx } from "@/components/ui";
import { indiaStates } from "@/lib/india-states";
import { countryOptions } from "@/lib/locale-options";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { Icon } from "@/components/icons";
import { Fold, OnPill, Panel, SetupTabs, commerceCss as css } from "@/components/commerce/pieces";
import { loadCommercePage } from "../commerce-shared";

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
      <div className="hue-sky">
      <SetupTabs storeId={store.id} current="shipping" />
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
      <div className="stagger grid gap-5 xl:grid-cols-2 xl:items-start" data-testid="zone-list">
        {zones.map((z) => (
          <ZoneCard key={z.id} zone={z} storeId={store.id} currency={currency} canManage={canManage} />
        ))}
      </div>
      {canManage && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2 lg:items-start">
          <Panel title="Add a delivery zone" icon="address">
            <ZoneForm storeId={store.id} defaultCountry={store.country ?? "IN"} />
          </Panel>
          <Panel title="Store pickup" icon="stores" hue="hue-green">
            <div>
              <ActionForm action={savePickupAction} testId="pickup-form">
                <input type="hidden" name="storeId" value={store.id} />
                <ACheck name="pickupEnabled" label="Let shoppers collect from the store" hint="Offered at checkout for every address, at no charge." defaultChecked={settings.pickupEnabled} />
                <ATextarea label="Pickup instructions (optional)" name="pickupInstructions" defaultValue={settings.pickupInstructions ?? ""} maxLength={300} hint="Shown to the shopper, for example the address and opening hours." />
                <div><SubmitButton variant="secondary" pendingLabel="Saving…">Save pickup</SubmitButton></div>
              </ActionForm>
            </div>
          </Panel>
        </div>
      )}
      </div>
    </>
  );
}

function ZoneForm({ storeId, zone, defaultCountry }: { storeId: string; zone?: ZoneWithRates; defaultCountry: string }) {
  const id = zone?.id ?? "new";
  return (
    <ActionForm action={saveShippingZoneAction} testId={zone ? undefined : "zone-form"}>
      <input type="hidden" name="storeId" value={storeId} />
      {zone && <input type="hidden" name="zoneId" value={zone.id} />}
      <AField label="Zone name" name="name" defaultValue={zone?.name ?? ""} maxLength={80} hint="Only you see this, for example South India or Rest of the world." />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`countries-${id}`} className="text-sm font-medium text-graphite-900">Countries</label>
        {/* Keyed by the saved list: a browser reset would otherwise bring back the list from before the save. */}
        <select key={(zone?.countries ?? []).join()} id={`countries-${id}`} name="countries" multiple size={5} defaultValue={zone?.countries ?? [defaultCountry]} className="w-full rounded-[var(--radius-control)] border border-graphite-400 bg-white p-1.5 text-base focus:border-accent-600 focus:outline-none focus:ring-4 focus:ring-accent-600/20 md:text-sm [&_option]:rounded-lg [&_option]:px-2 [&_option]:py-1.5" data-testid={zone ? undefined : "zone-countries"}>
          {countryOptions.map((c) => (
            <option key={c.code} value={c.code}>{c.name}</option>
          ))}
        </select>
        <p className="text-xs text-graphite-700">Hold Ctrl or Cmd to choose more than one on a computer.</p>
        <AError errorKey="countries" />
      </div>
      <Fold summary="Narrow to states or postal codes (optional)" icon="address" open={Boolean(zone && (zone.states.length > 0 || zone.postalPrefixes.length > 0))}>
        <fieldset>
          <legend className="text-sm font-medium text-graphite-900">Indian states (zone must be India only)</legend>
          <div className="mt-1 grid max-h-56 grid-cols-1 overflow-y-auto sm:grid-cols-2">
            {indiaStates.map((s) => (
              <label key={s.code} className="flex min-h-11 items-center gap-2.5 rounded-xl px-2 text-sm has-checked:bg-hue-soft has-checked:font-medium">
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
      </Fold>
      <ACheck name="enabled" label="Zone is on" defaultChecked={zone?.enabled ?? true} />
      <div><SubmitButton variant={zone ? "secondary" : "primary"} pendingLabel="Saving…">{zone ? "Save zone" : "Add zone"}</SubmitButton></div>
    </ActionForm>
  );
}

function RateForm({ storeId, zoneId, currency, rate }: { storeId: string; zoneId: string; currency: string; rate?: ShippingRate }) {
  return (
    <ActionForm action={saveShippingRateAction} testId={rate ? undefined : "rate-form"}>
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
  const running = zone.enabled && zone.rates.some((r) => r.enabled);
  return (
    <section className="min-w-0 overflow-hidden rounded-[var(--radius-card)] border border-graphite-200 bg-white shadow-e1">
      <div className={cx("px-4 pb-4 pt-4 sm:px-5", zone.enabled ? "bg-hue-soft" : "bg-graphite-100")} data-testid="zone-card">
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 break-words text-xl font-extrabold tracking-[-0.02em] text-navy-900">{zone.name}</h2>
          <span className="rounded-full bg-white"><OnPill on={zone.enabled} /></span>
        </div>
        <div aria-hidden="true" className="my-3 flex items-center gap-2 text-navy-900">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white shadow-e1"><Icon name="stores" /></span>
          <span className="relative h-10 flex-1">
            <span className="absolute inset-x-0 top-1/2 border-t-[3px] border-dashed border-navy-900/25" />
            {running && (
              <span className={cx(css.fill, "absolute inset-x-0 top-1/2 h-[3px] rounded-full bg-hue")} />
            )}
            <span className={cx(running && css.arrive, "absolute top-0 flex h-10 w-10 items-center justify-center rounded-full bg-navy-900 text-white", running ? "right-[12%]" : "left-0 opacity-60")}><Icon name="shipping" /></span>
          </span>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white shadow-e1"><Icon name="address" /></span>
        </div>
        <p className="break-words text-sm font-medium text-navy-900">{where}</p>
      </div>
      <ul className="flex flex-col divide-y-2 divide-dashed divide-graphite-200 px-4 sm:px-5" data-testid="rate-list">
        {zone.rates.length === 0 && <li className="py-4 text-sm text-graphite-700">No rates yet. Shoppers in this zone cannot check out until you add one.</li>}
        {zone.rates.map((r) => (
          <li key={r.id} className="py-4 text-sm" data-testid="rate-row">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 break-words font-bold text-navy-900">{r.name} <OnPill on={r.enabled} /></p>
                {r.etaText && <p className="mt-1 flex items-center gap-1.5 break-words text-graphite-700"><Icon name="pending" size="sm" className="text-hue-ink" />{r.etaText}</p>}
                {r.freeOverMinor != null && r.type !== "weight" && <p className="mt-1 font-medium text-success-700">Free over {formatMinor(r.freeOverMinor, currency)}</p>}
                {r.codFeeMinor > 0 && <p className="mt-1 text-graphite-700">Cash on delivery +{formatMinor(r.codFeeMinor, currency)}</p>}
              </div>
              {r.type !== "weight" && <span className="shrink-0 text-2xl font-extrabold tracking-[-0.03em] text-navy-900 tabular">{r.priceMinor === 0 ? "No charge" : formatMinor(r.priceMinor, currency)}</span>}
            </div>
            {r.type === "weight" && (
              <ul className="mt-2 flex flex-wrap gap-2">
                {r.weightTiers.map((t) => (
                  <li key={t.uptoGrams} className="rounded-2xl bg-hue-soft px-3 py-1.5 text-xs text-hue-ink">up to {t.uptoGrams} g <strong className="block text-base text-navy-900 tabular">{formatMinor(t.priceMinor, currency)}</strong></li>
                ))}
              </ul>
            )}
            {canManage && (
              <Fold summary="Edit or delete this rate" icon="settings" className="mt-3">
                <div className="flex flex-col gap-4">
                  <RateForm storeId={storeId} zoneId={zone.id} currency={currency} rate={r} />
                  <ActionForm action={deleteShippingRateAction}>
                    <input type="hidden" name="storeId" value={storeId} />
                    <input type="hidden" name="rateId" value={r.id} />
                    <div><SubmitButton variant="danger" pendingLabel="Deleting…">Delete rate</SubmitButton></div>
                  </ActionForm>
                </div>
              </Fold>
            )}
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="flex flex-col gap-2.5 px-4 pb-4 sm:px-5">
          <Fold open={zone.rates.length === 0} summary={<>Add a rate to {zone.name}</>} icon="add">
            <RateForm storeId={storeId} zoneId={zone.id} currency={currency} />
          </Fold>
          <Fold summary="Edit or delete this zone" icon="settings">
            <div className="flex flex-col gap-4">
              <ZoneForm storeId={storeId} zone={zone} defaultCountry="IN" />
              <ActionForm action={deleteShippingZoneAction}>
                <input type="hidden" name="storeId" value={storeId} />
                <input type="hidden" name="zoneId" value={zone.id} />
                <p className="text-xs text-graphite-700">Deleting a zone also deletes its rates. Orders already placed keep the delivery charge they were given.</p>
                <div><SubmitButton variant="danger" pendingLabel="Deleting…">Delete zone</SubmitButton></div>
              </ActionForm>
            </div>
          </Fold>
        </div>
      )}
    </section>
  );
}
