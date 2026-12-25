"use client";

import { useActionState, useState } from "react";
import { createRedirectAction, deleteRedirectAction, saveSeoAction } from "@/server/actions/seo";
import { Alert, Disclosure, Field, Input, Select, inputClass } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";
import { buildSeoPreview, DESCRIPTION_DISPLAY_MAX, META_DESCRIPTION_MAX, META_TITLE_MAX, TITLE_DISPLAY_MAX } from "@/lib/seo-preview";

export interface SeoFormValues {
  metaTitle: string;
  metaDescription: string;
  robots: "index" | "noindex";
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImageUrl: string;
}

export function SeoEditor({
  storeId,
  entityType,
  entityId,
  initial,
  previewUrl,
  fallbackTitle,
  fallbackDescription,
}: {
  storeId: string;
  entityType: string;
  entityId: string | null;
  initial: SeoFormValues;
  previewUrl: string;
  fallbackTitle: string;
  fallbackDescription: string;
}) {
  const [state, form] = useKeptForm(saveSeoAction);
  const fe = state.fieldErrors ?? {};
  const [title, setTitle] = useState(initial.metaTitle);
  const [desc, setDesc] = useState(initial.metaDescription);
  const preview = buildSeoPreview({ title, description: desc, url: previewUrl, fallbackTitle, fallbackDescription });
  return (
    <form {...form} className="flex flex-col gap-4" noValidate data-testid="seo-form">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="entityType" value={entityType} />
      <input type="hidden" name="entityId" value={entityId ?? ""} />

      <section aria-label="Search result preview" className="overflow-hidden rounded-[1.5rem] bg-hue-soft p-3 sm:p-5" data-testid="seo-preview">
        <div aria-hidden="true" className="flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-hue-ink shadow-e1">
          <Icon name="search" size="sm" />
          <span className="h-2 w-28 rounded-full bg-graphite-200" />
          <span className="h-5 w-0.5 animate-twinkle bg-hue-ink" />
        </div>
        <div className="mt-3 rounded-[1.25rem] bg-white p-4 shadow-e2 sm:p-5">
        <div className="truncate text-xs text-graphite-700" data-testid="seo-preview-url">{preview.displayUrl}</div>
        <div className="break-words text-xl font-medium leading-snug text-info-700" data-testid="seo-preview-title">{preview.title}</div>
        <div className="break-words text-sm text-graphite-700" data-testid="seo-preview-desc">{preview.description}</div>
        {preview.notes.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-xs text-graphite-500">
            {preview.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        </div>
        <p className="mt-3 px-1 text-xs font-medium text-graphite-700">How this page may look in search results (an approximation; search engines decide)</p>
        <div aria-hidden="true" className="mt-3 grid gap-2 px-4 opacity-60">
          <span className="h-2.5 w-2/3 rounded-full bg-white" />
          <span className="h-2.5 w-5/6 rounded-full bg-white" />
        </div>
      </section>

      <Field label="Page title" name="metaTitle" error={fe.metaTitle} hint={`${title.length} of ${META_TITLE_MAX} characters. Around ${TITLE_DISPLAY_MAX} usually fit in search results. Leave empty to use the automatic title.`}>
        <Input name="metaTitle" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={META_TITLE_MAX} invalid={!!fe.metaTitle} autoComplete="off" />
      </Field>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="metaDescription" className="text-sm font-medium text-graphite-900">Description</label>
        <textarea
          id="metaDescription"
          name="metaDescription"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          rows={3}
          maxLength={META_DESCRIPTION_MAX}
          aria-invalid={fe.metaDescription ? true : undefined}
          aria-describedby="metaDescription-hint"
          className={`${inputClass(!!fe.metaDescription)} py-2`}
        />
        <p id="metaDescription-hint" className="text-xs text-graphite-500">{desc.length} of {META_DESCRIPTION_MAX} characters. Around {DESCRIPTION_DISPLAY_MAX} usually fit. Leave empty to use the automatic description.</p>
        {fe.metaDescription && <p className="text-xs font-medium text-danger-700" role="alert">{fe.metaDescription}</p>}
      </div>
      <Field label="Show in search engines" name="robots" hint="Choose “Hide” to ask search engines not to list this page. The page stays reachable by its address.">
        <Select name="robots" defaultValue={initial.robots}>
          <option value="index">Show (allow indexing)</option>
          <option value="noindex">Hide (noindex)</option>
        </Select>
      </Field>
      <Disclosure summary="Social sharing and canonical address (optional)">
        <div className="flex flex-col gap-4">
          <Field label="Social title" name="ogTitle" error={fe.ogTitle} hint="Used when the page is shared. Empty = the page title.">
            <Input name="ogTitle" defaultValue={initial.ogTitle} maxLength={META_TITLE_MAX} invalid={!!fe.ogTitle} />
          </Field>
          <Field label="Social description" name="ogDescription" error={fe.ogDescription} hint="Empty = the description above.">
            <Input name="ogDescription" defaultValue={initial.ogDescription} maxLength={META_DESCRIPTION_MAX} invalid={!!fe.ogDescription} />
          </Field>
          <Field label="Social image address" name="ogImageUrl" error={fe.ogImageUrl} hint="A full https:// link to an image you host. Uploading an image here is not available yet.">
            <Input name="ogImageUrl" defaultValue={initial.ogImageUrl} invalid={!!fe.ogImageUrl} inputMode="url" autoComplete="off" />
          </Field>
          <Field label="Canonical address" name="canonicalUrl" error={fe.canonicalUrl} hint="Leave empty unless you know you need it. It must use this store's own address or one of its verified domains.">
            <Input name="canonicalUrl" defaultValue={initial.canonicalUrl} invalid={!!fe.canonicalUrl} inputMode="url" autoComplete="off" />
          </Field>
        </div>
      </Disclosure>
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div>
        <SubmitButton pendingLabel="Saving…">Save search settings</SubmitButton>
      </div>
    </form>
  );
}

export function RedirectForm({ storeId }: { storeId: string }) {
  const [state, action] = useActionState(createRedirectAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-3" noValidate data-testid="redirect-form">
      <input type="hidden" name="storeId" value={storeId} />
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_11rem]">
      <Field label="Old path" name="fromPath" error={fe.fromPath} hint="For example /old-scarf">
        <Input name="fromPath" defaultValue={state.ok ? "" : (state.values?.fromPath ?? "")} invalid={!!fe.fromPath} autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </Field>
      <Field label="New path" name="toPath" error={fe.toPath} hint="For example /products/handloom-scarf. Only pages on your own store.">
        <Input name="toPath" defaultValue={state.ok ? "" : (state.values?.toPath ?? "")} invalid={!!fe.toPath} autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </Field>
      <Field label="Type" name="status" hint="Permanent is for pages that moved for good.">
        <Select name="status" defaultValue="301">
          <option value="301">Permanent (301)</option>
          <option value="302">Temporary (302)</option>
        </Select>
      </Field>
      </div>
      {state.message && !fe.fromPath && !fe.toPath && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div>
        <SubmitButton variant="secondary" pendingLabel="Adding…">Add redirect</SubmitButton>
      </div>
    </form>
  );
}

export function DeleteRedirectForm({ storeId, redirectId, label }: { storeId: string; redirectId: string; label: string }) {
  const [state, action] = useActionState(deleteRedirectAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="redirectId" value={redirectId} />
      <SubmitButton variant="danger" size="sm" pendingLabel="Removing…">{`Remove ${label}`}</SubmitButton>
      {state.message && !state.ok && <span className="text-xs text-danger-700" role="alert">{state.message}</span>}
    </form>
  );
}
