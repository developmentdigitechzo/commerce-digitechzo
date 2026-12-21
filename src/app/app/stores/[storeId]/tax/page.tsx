import { deleteTaxRateAction, saveTaxRateAction, saveTaxSettingsAction } from "@/server/actions/commerce";
import { getCommerceSettings } from "@/server/modules/order-settings";
import { listTaxRates } from "@/server/modules/tax";
import { can } from "@/server/tenancy/permissions";
import { ACheck, AField, ASelect, ATextarea, ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Card, PageHeader, SectionTitle } from "@/components/ui";
import { indiaStates } from "@/lib/india-states";
import { countryOptions } from "@/lib/locale-options";
import { CommerceTabs, loadCommercePage } from "../commerce-shared";

export const metadata = { title: "Tax, invoices and returns" };

export default async function TaxPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const page = await loadCommercePage(storeId, "Tax, invoices and returns", "orders.read");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, crumbs } = page;
  const canEdit = can(ctx.role, "store.update");
  const canRates = can(ctx.role, "commerce.manage");
  const [s, rates] = await Promise.all([getCommerceSettings(db, ctx, store.id), listTaxRates(db, ctx, store.id)]);
  return (
    <>
      <PageHeader breadcrumb={crumbs} title="Tax, invoices and returns" description="How tax is worked out, what your invoices say and how long customers can ask for a return." />
      <CommerceTabs storeId={store.id} current="tax" />
      <div className="mb-5" data-testid="tax-notice">
        <Alert tone="warning" title="You are responsible for your tax rates">
          DigiTechzo applies the rates and details you enter here. It does not check them and does not give tax advice. Confirm rates, HSN codes and invoice wording with your own accountant.
        </Alert>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_24rem] lg:items-start">
        <Card>
          <div className="px-4 py-4">
            <ActionForm action={saveTaxSettingsAction} testId="tax-form" className="flex flex-col gap-6">
              <input type="hidden" name="storeId" value={store.id} />
              {!canEdit && <Alert tone="info">Your role can view these settings but not change them.</Alert>}
              <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
                <legend className="mb-1 text-sm font-semibold text-navy-900">Tax</legend>
                <ASelect label="How tax is calculated" name="taxMode" defaultValue={s.taxMode} hint="India GST splits tax into CGST + SGST for deliveries inside your state and IGST for other states.">
                  <option value="simple">One rate (by country or region)</option>
                  <option value="gst_india">India GST</option>
                </ASelect>
                <ASelect label="State you sell from (India GST)" name="originState" defaultValue={s.originState ?? ""}>
                  <option value="">Not set</option>
                  {indiaStates.map((st) => (
                    <option key={st.code} value={st.code}>{st.name}</option>
                  ))}
                </ASelect>
                <AField
                  label="Default tax rate (%)"
                  name="taxPercent"
                  defaultValue={String(s.taxRateBp / 100)}
                  inputMode="decimal"
                  hint="Used when a product, its category or the delivery region has no rate of its own. Enter 0 if you do not charge tax."
                />
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <ACheck name="taxInclusive" label="Prices already include tax" hint="When on, tax is shown but not added on top of the price." defaultChecked={s.taxInclusive} testId="tax-inclusive" />
                  <ACheck name="shippingTaxable" label="Charge tax on delivery fees" defaultChecked={s.shippingTaxable} />
                </div>
              </fieldset>
              <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
                <legend className="mb-1 text-sm font-semibold text-navy-900">Seller details on invoices</legend>
                <AField label="Legal business name" name="sellerLegalName" defaultValue={s.sellerLegalName ?? ""} maxLength={160} hint="Empty = your store name is shown." />
                <AField label="Tax registration number" name="sellerTaxId" defaultValue={s.sellerTaxId ?? ""} maxLength={40} hint='For example your GSTIN. Invoices are titled "Tax invoice" only when this is filled in.' />
                <AField label="What the number is called" name="sellerTaxIdLabel" defaultValue={s.sellerTaxIdLabel ?? ""} maxLength={30} hint="For example GSTIN or VAT no. Empty = Tax ID." />
                <div className="sm:col-span-2">
                  <ATextarea label="Business address" name="sellerAddress" defaultValue={s.sellerAddress ?? ""} maxLength={400} />
                </div>
                <p className="text-xs text-graphite-500 sm:col-span-2">
                  An invoice number is issued when you mark an order as shipped. Numbers run 1, 2, 3 with no gaps, and each invoice keeps the seller details it was issued with. The next number is {s.nextInvoiceNumber}.
                </p>
              </fieldset>
              <fieldset disabled={!canEdit} className="max-w-xs">
                <legend className="mb-1 text-sm font-semibold text-navy-900">Returns</legend>
                <AField
                  label="Days after delivery a customer can ask for a return"
                  name="returnWindowDays"
                  defaultValue={s.returnWindowDays === null ? "" : String(s.returnWindowDays)}
                  inputMode="numeric"
                  hint="Empty = customers cannot request returns from their order page. You approve or reject every request."
                />
              </fieldset>
              {canEdit && <div><SubmitButton pendingLabel="Saving…">Save tax, invoice and returns settings</SubmitButton></div>}
            </ActionForm>
          </div>
        </Card>
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="info">Rates by country or region</SectionTitle></div>
          <p className="px-4 pt-3 text-xs text-graphite-500">
            Used for deliveries to that place instead of the default rate. With India GST on, deliveries inside India use product, category or default GST rates instead (set them on each product or category).
          </p>
          <ul className="divide-y divide-graphite-100" data-testid="tax-rate-list">
            {rates.length === 0 && <li className="px-4 py-3 text-sm text-graphite-700">No regional rates. The default rate applies everywhere.</li>}
            {rates.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium text-graphite-900">{countryOptions.find((c) => c.code === r.country)?.name ?? r.country}{r.region ? ` (${r.region})` : ""}</span>
                  <span className="block text-graphite-700">{r.label} {r.rateBp / 100}%</span>
                </span>
                {canRates && (
                  <ActionForm action={deleteTaxRateAction} className="flex flex-col items-end gap-1">
                    <input type="hidden" name="storeId" value={store.id} />
                    <input type="hidden" name="rateId" value={r.id} />
                    <SubmitButton variant="secondary" size="sm" pendingLabel="Deleting…">Delete</SubmitButton>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          {canRates && (
            <div className="border-t border-graphite-200 px-4 py-4">
              <ActionForm action={saveTaxRateAction} testId="tax-rate-form" resetOnSuccess>
                <input type="hidden" name="storeId" value={store.id} />
                <ASelect label="Country" name="country" defaultValue={store.country ?? "IN"}>
                  {countryOptions.map((c) => (
                    <option key={c.code} value={c.code}>{c.name}</option>
                  ))}
                </ASelect>
                <AField label="Region code (optional)" name="region" maxLength={10} hint="Empty = the whole country. Saving the same country and region again replaces the rate." />
                <AField label="Name on the order" name="label" maxLength={20} hint="For example VAT or Sales tax." />
                <AField label="Rate (%)" name="ratePercent" errorKey="rateBp" inputMode="decimal" />
                <div><SubmitButton variant="secondary" pendingLabel="Saving…">Save rate</SubmitButton></div>
              </ActionForm>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
