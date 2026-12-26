"use client";

import { saveProductAction } from "@/server/actions/catalogue";
import { Alert, Field, Input, Select, cx, inputClass, StickyActions } from "@/components/ui";
import { Fold, ProductPicture } from "@/components/commerce/pieces";
import { ShelfPreview } from "@/components/commerce/ticket";
import { useFreshMessage } from "@/components/use-fresh-message";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";

export interface ProductFormDefaults {
  productId?: string;
  /** Last-changed time of the stored product. */
  stamp?: string;
  name: string;
  slug: string;
  description: string;
  status: "draft" | "active" | "archived";
  price: string;
  categoryId: string;
  hsnCode?: string;
  taxPercent?: string;
}

export function ProductForm({
  storeId,
  currency,
  categories,
  defaults,
  readOnly = false,
  preview = false,
}: {
  storeId: string;
  currency: string;
  categories: { id: string; name: string }[];
  defaults: ProductFormDefaults;
  readOnly?: boolean;
  /** New products: a card that shows the product as it is typed. */
  preview?: boolean;
}) {
  const [state, form] = useKeptForm(saveProductAction);
  // Typed values matter after a refusal only; after a save the stored product is the truth.
  const v = { ...defaults, ...(state.ok ? {} : state.values) } as ProductFormDefaults;
  const fe = state.fieldErrors ?? {};
  const message = useFreshMessage(state, defaults.stamp ?? "");
  const editing = Boolean(defaults.productId);
  return (
    <form key={`${state.ok}|${state.message ?? ""}|${defaults.status}`} {...form} className={cx("gap-6", preview ? "grid md:grid-cols-[14rem_1fr] md:items-start" : "flex flex-col")} noValidate>
      {preview && (
        <div className="max-md:mx-auto max-md:w-44 md:sticky md:top-24">
          <ShelfPreview currency={currency} picture={(name) => <ProductPicture name={name} className="aspect-square w-full" />} />
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-4">
      <input type="hidden" name="storeId" value={storeId} />
      {defaults.productId && <input type="hidden" name="productId" value={defaults.productId} />}
      {message && <Alert tone={state.ok ? "success" : "danger"}>{message}</Alert>}
      <fieldset disabled={readOnly} className="flex flex-col gap-4">
        <Field label="Product name" name="name" error={fe.name}>
          <Input name="name" defaultValue={v.name} invalid={!!fe.name} required maxLength={120} placeholder="e.g. Handloom cotton scarf" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Base price (${currency})`} name="price" error={fe.price ?? fe.basePriceMinor} hint="Whole and decimal amount, e.g. 499.00. Stored exactly, never rounded.">
            <Input name="price" inputMode="decimal" defaultValue={v.price} invalid={!!(fe.price ?? fe.basePriceMinor)} required placeholder="0.00" />
          </Field>
          <Field label="Status" name="status" error={fe.status} hint="Only active products count toward the setup checklist.">
            <Select name="status" defaultValue={v.status} invalid={!!fe.status}>
              <option value="draft">Draft</option>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="URL handle" name="slug" error={fe.slug} hint={editing ? "Unique in this store." : "Leave blank to generate from the name."}>
            <Input name="slug" defaultValue={v.slug} invalid={!!fe.slug} maxLength={80} placeholder="handloom-cotton-scarf" className={`${inputClass(!!fe.slug)} font-mono`} />
          </Field>
          <Field label="Category" name="categoryId" error={fe.categoryId}>
            <Select name="categoryId" defaultValue={v.categoryId} invalid={!!fe.categoryId}>
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Description" name="description" error={fe.description}>
          <textarea
            id="description"
            name="description"
            rows={4}
            maxLength={5000}
            defaultValue={v.description}
            className={`${inputClass(!!fe.description)} py-2`}
          />
        </Field>
        <Fold summary="Tax details for invoices (optional)" icon="billing" open={!!(v.hsnCode || v.taxPercent || fe.hsnCode || fe.taxPercent || fe.taxRateBp)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="HSN code (optional)" name="hsnCode" error={fe.hsnCode} hint="2 to 8 digits. Printed on invoices.">
            <Input name="hsnCode" inputMode="numeric" defaultValue={v.hsnCode ?? ""} invalid={!!fe.hsnCode} maxLength={8} />
          </Field>
          <Field label="Tax rate for this product (%, optional)" name="taxPercent" error={fe.taxPercent ?? fe.taxRateBp} hint="Empty = use the category's rate, then the store's default. You are responsible for the rate.">
            <Input name="taxPercent" inputMode="decimal" defaultValue={v.taxPercent ?? ""} invalid={!!(fe.taxPercent ?? fe.taxRateBp)} />
          </Field>
        </div>
        </Fold>
      </fieldset>
      {!readOnly && (
        <StickyActions>
          <SubmitButton pendingLabel="Saving…">{editing ? "Save changes" : "Create product"}</SubmitButton>
        </StickyActions>
      )}
      </div>
    </form>
  );
}
