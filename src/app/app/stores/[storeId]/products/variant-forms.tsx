"use client";

import { useActionState, useState } from "react";
import {
  adjustStockAction,
  archiveProductAction,
  archiveVariantAction,
  restoreProductAction,
  saveVariantAction,
} from "@/server/actions/catalogue";
import { Alert, Field, Input, Select, cx, inputClass } from "@/components/ui";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";

/** Remounts a form when an action result arrives so uncontrolled fields re-sync to echoed values (or clear on success). */
const stateKey = (s: { ok: boolean; message?: string; values?: Record<string, string> }) =>
  `${s.ok}|${s.message ?? ""}|${JSON.stringify(s.values ?? {})}`;

const TICK = "inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full border border-graphite-300 bg-white px-4 text-sm font-medium text-graphite-900 transition-colors duration-150 has-checked:border-transparent has-checked:bg-hue-soft";

export function AddVariantForm({ storeId, productId, currency }: { storeId: string; productId: string; currency: string }) {
  const [state, form] = useKeptForm(saveVariantAction);
  const v = state.ok ? {} : (state.values ?? {});
  const fe = state.fieldErrors ?? {};
  return (
    <form key={stateKey(state)} {...form} className="grid gap-x-3 gap-y-4 sm:grid-cols-2 xl:grid-cols-3" noValidate data-testid="add-variant-form">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="productId" value={productId} />
      {state.message && (
        <div className="sm:col-span-2 xl:col-span-3">
          <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>
        </div>
      )}
      <Field label="SKU" name="sku" error={fe.sku}>
        <Input name="sku" defaultValue={v.sku} invalid={!!fe.sku} required maxLength={64} placeholder="SCARF-RED-M" className={cx(inputClass(!!fe.sku), "font-mono uppercase")} />
      </Field>
      <Field label="Variant title" name="title" error={fe.title}>
        <Input name="title" defaultValue={v.title} invalid={!!fe.title} required maxLength={120} placeholder="Red / M" />
      </Field>
      <Field label="Options" name="options" error={fe.options} hint="Optional. Name: value pairs">
        <Input name="options" defaultValue={v.options} invalid={!!fe.options} placeholder="Color: Red, Size: M" />
      </Field>
      <Field label={`Price override (${currency})`} name="variant-price" error={fe.price} hint="Blank uses the base price">
        <Input name="price" id="variant-price" inputMode="decimal" defaultValue={v.price} invalid={!!fe.price} placeholder="Optional" />
      </Field>
      <Field label="Weight (grams)" name="weightGrams" error={fe.weightGrams} hint="Optional. Needed for delivery rates priced by weight.">
        <Input name="weightGrams" inputMode="numeric" defaultValue={v.weightGrams ?? ""} invalid={!!fe.weightGrams} placeholder="Optional" />
      </Field>
      <Field label="Opening stock" name="initialStock" error={fe.initialStock}>
        <Input name="initialStock" inputMode="numeric" defaultValue={v.initialStock ?? "0"} invalid={!!fe.initialStock} />
      </Field>
      <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-3">
      <label className={TICK}>
        <input type="checkbox" name="trackStock" defaultChecked className="h-5 w-5 accent-accent-700" /> Track stock
      </label>
      <label className={TICK}>
        <input type="checkbox" name="allowNegative" className="h-5 w-5 accent-accent-700" /> Allow negative stock (backorders)
      </label>
      </div>
      <div className="sm:col-span-2 xl:col-span-3">
        <SubmitButton pendingLabel="Adding…" className="max-sm:w-full">Add variant</SubmitButton>
      </div>
    </form>
  );
}

const ADD_REASONS = [
  { value: "restock", label: "Restock" },
  { value: "returned", label: "Customer return" },
  { value: "correction", label: "Count correction" },
  { value: "other", label: "Other" },
] as const;
const REMOVE_REASONS = [
  { value: "damaged", label: "Damaged or lost" },
  { value: "correction", label: "Count correction" },
  { value: "other", label: "Other" },
] as const;

export function AdjustStockForm({ storeId, variantId, sku }: { storeId: string; variantId: string; sku: string }) {
  const [state, action] = useActionState(adjustStockAction, { ok: false });
  const v = state.ok ? {} : (state.values ?? {});
  const fe = state.fieldErrors ?? {};
  const id = `adj-${variantId}`;
  // Reasons must agree with the direction (the server rejects "restock" for a removal), so only
  // offer the valid ones and reset the reason when the direction changes.
  const [direction, setDirection] = useState<"add" | "remove">(v.direction === "remove" ? "remove" : "add");
  const reasons = direction === "remove" ? REMOVE_REASONS : ADD_REASONS;
  const [reason, setReason] = useState<string>(v.reason ?? reasons[0]!.value);
  const reasonValue = reasons.some((r) => r.value === reason) ? reason : reasons[0]!.value;
  return (
    <form key={stateKey(state)} action={action} className="grid grid-cols-2 gap-3 sm:grid-cols-[9rem_6rem_1fr]" noValidate aria-label={`Adjust stock for ${sku}`}>
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="variantId" value={variantId} />
      {state.message && <div className="col-span-full"><Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert></div>}
      <Field label="Change" name={`${id}-direction`}>
        <Select name="direction" id={`${id}-direction`} value={direction} onChange={(e) => setDirection(e.target.value === "remove" ? "remove" : "add")}>
          <option value="add">Add stock</option>
          <option value="remove">Remove stock</option>
        </Select>
      </Field>
      <Field label="Quantity" name={`${id}-quantity`} error={fe.quantity ?? fe.delta}>
        <Input name="quantity" id={`${id}-quantity`} inputMode="numeric" required defaultValue={v.quantity} invalid={!!(fe.quantity ?? fe.delta)} placeholder="0" />
      </Field>
      <div className="max-sm:col-span-2">
        <Field label="Reason" name={`${id}-reason`} error={fe.reason}>
          <Select name="reason" id={`${id}-reason`} value={reasonValue} onChange={(e) => setReason(e.target.value)}>
            {reasons.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="col-span-full">
        <Field label="Note (optional)" name={`${id}-note`} error={fe.note}>
          <Input name="note" id={`${id}-note`} defaultValue={v.note} maxLength={300} placeholder="e.g. Supplier delivery #1042" />
        </Field>
      </div>
      <div className="col-span-full">
        <SubmitButton pendingLabel="Updating…" className="max-sm:w-full">Update stock</SubmitButton>
      </div>
    </form>
  );
}

export function ArchiveVariantForm({ storeId, variantId }: { storeId: string; variantId: string }) {
  const [state, action] = useActionState(archiveVariantAction, { ok: false });
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="variantId" value={variantId} />
      {state.message && !state.ok && <span className="text-xs text-danger-700" role="alert">{state.message}</span>}
      <SubmitButton variant="danger" pendingLabel="Archiving…">Archive variant</SubmitButton>
    </form>
  );
}

export function ArchiveProductForm({ storeId, productId, archived }: { storeId: string; productId: string; archived: boolean }) {
  const [state, action] = useActionState(archived ? restoreProductAction : archiveProductAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="productId" value={productId} />
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div>
        <SubmitButton variant={archived ? "secondary" : "danger"} pendingLabel={archived ? "Restoring…" : "Archiving…"}>
          {archived ? "Restore as draft" : "Archive product"}
        </SubmitButton>
      </div>
    </form>
  );
}
