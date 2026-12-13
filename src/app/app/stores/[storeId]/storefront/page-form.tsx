"use client";

import { useActionState } from "react";
import { savePageAction } from "@/server/actions/storefront";
import { Alert, Field, Input, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function PageForm({ storeId, pageId, title, body, published }: { storeId: string; pageId: string; title: string; body: string; published: boolean }) {
  const [state, action] = useActionState(savePageAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  const v = state.values;
  const bodyId = `body-${pageId}`;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="pageId" value={pageId} />
      <Field label="Title" name={`title-${pageId}`} error={fe.title}>
        <Input name="title" id={`title-${pageId}`} defaultValue={v?.title ?? title} maxLength={80} invalid={!!fe.title} />
      </Field>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={bodyId} className="text-sm font-medium text-graphite-900">Page text</label>
        <textarea
          id={bodyId}
          name="body"
          defaultValue={v?.body ?? body}
          rows={10}
          maxLength={20000}
          aria-invalid={fe.body ? true : undefined}
          aria-describedby={`${bodyId}-hint${fe.body ? ` ${bodyId}-err` : ""}`}
          className={`${inputClass(!!fe.body)} py-2 font-mono text-[13px] leading-relaxed`}
        />
        <p id={`${bodyId}-hint`} className="text-xs text-graphite-500">
          Plain text. Start a line with “# ” for a heading, “## ” for a smaller heading, “- ” for a bullet. Separate paragraphs with a blank line. HTML and links are not supported.
        </p>
        {fe.body && <p id={`${bodyId}-err`} className="text-xs font-medium text-danger-700" role="alert">{fe.body}</p>}
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm md:min-h-9">
        <input type="checkbox" name="published" defaultChecked={v ? v.published === "on" : published} className="h-5 w-5 accent-accent-600" />
        <span className="font-medium text-graphite-900">Published</span>
        <span className="text-xs text-graphite-500">Visible in your store footer.</span>
      </label>
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div>
        <SubmitButton variant="secondary" pendingLabel="Saving…">Save page</SubmitButton>
      </div>
    </form>
  );
}
