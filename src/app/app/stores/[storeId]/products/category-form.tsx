"use client";

import { useActionState } from "react";
import { createCategoryAction } from "@/server/actions/catalogue";
import { Alert, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function CategoryForm({ storeId }: { storeId: string }) {
  const [state, action] = useActionState(createCategoryAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  return (
    <form key={`${state.ok}|${state.message ?? ""}`} action={action} className="mt-4 flex flex-col gap-2 border-t border-graphite-200 pt-4 sm:max-w-md" noValidate>
      <input type="hidden" name="storeId" value={storeId} />
      <label htmlFor="category-name" className="text-sm font-medium text-graphite-900">New category</label>
      <div className="flex gap-2">
        <div className="flex-1">
          <Input name="name" id="category-name" defaultValue={state.ok ? "" : state.values?.name} invalid={!!fe.name || !!fe.slug} maxLength={80} placeholder="e.g. Home decor" required />
        </div>
        <SubmitButton variant="secondary" pendingLabel="Adding…">Add</SubmitButton>
      </div>
      <details className="text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-graphite-700 md:min-h-8">Tax details for this category (optional)</summary>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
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
      </details>
      {(fe.name || fe.slug) && <p className="text-xs font-medium text-danger-700" role="alert">{fe.name ?? fe.slug}</p>}
      {state.message && (!state.ok ? <Alert>{state.message}</Alert> : <Alert tone="success">{state.message}</Alert>)}
    </form>
  );
}
