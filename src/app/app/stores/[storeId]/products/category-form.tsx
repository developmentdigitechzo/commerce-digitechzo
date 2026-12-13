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
      {(fe.name || fe.slug) && <p className="text-xs font-medium text-danger-700" role="alert">{fe.name ?? fe.slug}</p>}
      {state.message && (!state.ok ? <Alert>{state.message}</Alert> : <Alert tone="success">{state.message}</Alert>)}
    </form>
  );
}
