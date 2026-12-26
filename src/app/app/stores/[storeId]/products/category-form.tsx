"use client";

import { useActionState } from "react";
import { archiveCategoryAction, createCategoryAction, saveCategoryAction } from "@/server/actions/catalogue";
import { Alert, Field, Input } from "@/components/ui";
import { Fold } from "@/components/commerce/pieces";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";

export function CategoryForm({ storeId }: { storeId: string }) {
  const [state, action] = useActionState(createCategoryAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  return (
    <form key={`${state.ok}|${state.message ?? ""}`} action={action} className="mt-4 flex flex-col gap-2 sm:max-w-lg" noValidate>
      <input type="hidden" name="storeId" value={storeId} />
      <label htmlFor="category-name" className="text-sm font-medium text-graphite-900">New category</label>
      <div className="flex gap-2">
        <div className="flex-1">
          <Input name="name" id="category-name" defaultValue={state.ok ? "" : state.values?.name} invalid={!!fe.name || !!fe.slug} maxLength={80} placeholder="e.g. Home decor" required />
        </div>
        <SubmitButton variant="secondary" pendingLabel="Adding…">Add</SubmitButton>
      </div>
      <Fold summary="Tax details for this category (optional)" icon="billing" className="text-sm">
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <label htmlFor="category-hsn" className="text-sm font-medium text-graphite-900">HSN code</label>
            <Input name="hsnCode" id="category-hsn" inputMode="numeric" maxLength={8} defaultValue={state.ok ? "" : state.values?.hsnCode} invalid={!!fe.hsnCode} />
            {fe.hsnCode && <p className="text-xs font-medium text-danger-700" role="alert">{fe.hsnCode}</p>}
          </div>
          <div>
            <label htmlFor="category-tax" className="text-sm font-medium text-graphite-900">Tax rate (%)</label>
            <Input name="taxPercent" id="category-tax" inputMode="decimal" defaultValue={state.ok ? "" : state.values?.taxPercent} invalid={!!fe.taxPercent} />
            {fe.taxPercent && <p className="text-xs font-medium text-danger-700" role="alert">{fe.taxPercent}</p>}
          </div>
        </div>
        <p className="mt-1 text-xs text-graphite-500">Used for products in this category that have no rate of their own.</p>
      </Fold>
      {(fe.name || fe.slug) && <p className="text-xs font-medium text-danger-700" role="alert">{fe.name ?? fe.slug}</p>}
      {state.message && (!state.ok ? <Alert>{state.message}</Alert> : <Alert tone="success">{state.message}</Alert>)}
    </form>
  );
}

export function CategoryEditor({ storeId, category }: { storeId: string; category: { id: string; name: string; hsnCode: string; taxPercent: string } }) {
  const [state, form, saves] = useKeptForm(saveCategoryAction);
  const [removal, remove] = useActionState(archiveCategoryAction, { ok: false });
  const v = state.ok ? category : { ...category, ...(state.values ?? {}) };
  const fe = state.fieldErrors ?? {};
  const id = (k: string) => `cat-${category.id}-${k}`;
  return (
    <div className="flex flex-col gap-4">
      <form key={saves} {...form} className="grid gap-3 sm:grid-cols-[1fr_8rem_8rem]" noValidate aria-label={`Edit ${category.name}`}>
        <input type="hidden" name="storeId" value={storeId} />
        <input type="hidden" name="categoryId" value={category.id} />
        <Field label="Name" name={id("name")} error={fe.name}>
          <Input name="name" id={id("name")} defaultValue={v.name} invalid={!!fe.name} maxLength={80} required />
        </Field>
        <Field label="HSN code" name={id("hsn")} error={fe.hsnCode}>
          <Input name="hsnCode" id={id("hsn")} inputMode="numeric" maxLength={8} defaultValue={v.hsnCode} invalid={!!fe.hsnCode} />
        </Field>
        <Field label="Tax rate (%)" name={id("tax")} error={fe.taxPercent ?? fe.taxRateBp}>
          <Input name="taxPercent" id={id("tax")} inputMode="decimal" defaultValue={v.taxPercent} invalid={!!(fe.taxPercent ?? fe.taxRateBp)} />
        </Field>
        {state.message && <div className="sm:col-span-3"><Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert></div>}
        <div className="sm:col-span-3"><SubmitButton variant="secondary" pendingLabel="Saving…">Save category</SubmitButton></div>
      </form>
      <form action={remove} className="flex flex-col items-start gap-2 border-t border-graphite-200 pt-3">
        <input type="hidden" name="storeId" value={storeId} />
        <input type="hidden" name="categoryId" value={category.id} />
        <p className="text-xs text-graphite-700">Its products stay in your shop without a category, and use their own or the store&apos;s tax rate.</p>
        {removal.message && !removal.ok && <Alert>{removal.message}</Alert>}
        <SubmitButton variant="danger" size="sm" pendingLabel="Removing…">Remove category</SubmitButton>
      </form>
    </div>
  );
}
