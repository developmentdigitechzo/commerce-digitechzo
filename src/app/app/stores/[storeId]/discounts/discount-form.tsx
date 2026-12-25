import { saveDiscountAction } from "@/server/actions/commerce";
import { ACheck, AError, AField, ASelect, ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";

export interface DiscountFormValues {
  discountId?: string;
  code: string;
  type: "percentage" | "fixed";
  value: string;
  minOrder: string;
  startsAt: string;
  endsAt: string;
  usageLimit: string;
  perCustomerLimit: string;
  appliesTo: "all" | "products" | "categories";
  productIds: string[];
  categoryIds: string[];
  enabled: boolean;
}

/** Create or edit a discount code. Amounts are in the store currency; times are in the store time zone. */
export function DiscountForm({
  storeId,
  currency,
  timezone,
  initial,
  products,
  categories,
}: {
  storeId: string;
  currency: string;
  timezone: string;
  initial: DiscountFormValues;
  products: { id: string; name: string }[];
  categories: { id: string; name: string }[];
}) {
  const edit = Boolean(initial.discountId);
  return (
    <ActionForm action={saveDiscountAction} testId="discount-form">
      <input type="hidden" name="storeId" value={storeId} />
      {edit && <input type="hidden" name="discountId" value={initial.discountId} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <AField label="Code" name="code" defaultValue={initial.code} maxLength={32} autoCapitalize="characters" autoComplete="off" hint="What shoppers type. Letters, numbers, - and _. Capitals and small letters are treated the same." />
        <ASelect label="Type" name="type" defaultValue={initial.type}>
          <option value="percentage">Percentage off</option>
          <option value="fixed">Fixed amount off ({currency})</option>
        </ASelect>
        <AField label="Discount" name="value" errorKey="value" defaultValue={initial.value} inputMode="decimal" hint={`For a percentage enter 10 for 10%. For a fixed amount enter the amount in ${currency}.`} />
        <AField label={`Minimum order (${currency}, optional)`} name="minOrder" errorKey="minOrderMinor" defaultValue={initial.minOrder} inputMode="decimal" hint="Value of the goods before delivery and tax. Empty = no minimum." />
        <AField label="Starts (optional)" name="startsAt" type="datetime-local" defaultValue={initial.startsAt} hint={`Store time zone: ${timezone}. Empty = usable right away.`} />
        <AField label="Ends (optional)" name="endsAt" type="datetime-local" defaultValue={initial.endsAt} hint="Empty = no end date." />
        <AField label="Total uses allowed (optional)" name="usageLimit" defaultValue={initial.usageLimit} inputMode="numeric" hint="Across all customers. A cancelled or expired order gives its use back." />
        <AField
          label="Uses per customer (optional)"
          name="perCustomerLimit"
          defaultValue={initial.perCustomerLimit}
          inputMode="numeric"
          hint="Counted by the email or phone typed at checkout. Shoppers are not signed in, so a different email or phone counts as a different customer."
        />
      </div>
      <ASelect label="Applies to" name="appliesTo" defaultValue={initial.appliesTo} hint="For selected products or categories, tick them below. Only matching items are discounted.">
        <option value="all">Everything in the store</option>
        <option value="products">Selected products</option>
        <option value="categories">Selected categories</option>
      </ASelect>
      <AError errorKey="targetIds" />
      {(products.length > 0 || categories.length > 0) && (
        <details className="rounded-md border border-graphite-200 p-3" open={initial.appliesTo !== "all"}>
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-graphite-900 md:min-h-8">Choose products or categories</summary>
          <p className="mt-1 text-xs text-graphite-500">Only the list that matches &quot;Applies to&quot; is used.</p>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <fieldset>
              <legend className="text-sm font-medium text-graphite-900">Categories</legend>
              <div className="mt-1 flex max-h-56 flex-col overflow-y-auto">
                {categories.length === 0 && <p className="text-sm text-graphite-500">No categories yet.</p>}
                {categories.map((c) => (
                  <label key={c.id} className="flex min-h-11 items-center gap-2 text-sm md:min-h-8">
                    <input type="checkbox" name="targetIds" value={c.id} defaultChecked={initial.categoryIds.includes(c.id)} className="h-5 w-5" /> {c.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-sm font-medium text-graphite-900">Products</legend>
              <div className="mt-1 flex max-h-56 flex-col overflow-y-auto">
                {products.length === 0 && <p className="text-sm text-graphite-500">No products yet.</p>}
                {products.map((p) => (
                  <label key={p.id} className="flex min-h-11 items-center gap-2 text-sm md:min-h-8">
                    <input type="checkbox" name="targetIds" value={p.id} defaultChecked={initial.productIds.includes(p.id)} className="h-5 w-5" /> {p.name}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </details>
      )}
      <ACheck name="enabled" label="Code is on" hint="Turn off to stop new uses without deleting the code or its history." defaultChecked={initial.enabled} />
      <div>
        <SubmitButton pendingLabel="Saving…">{edit ? "Save discount" : "Create discount"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
