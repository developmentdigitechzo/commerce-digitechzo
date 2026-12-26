"use client";

import { useState } from "react";
import { Scene } from "@/components/art";
import { Icon } from "@/components/icons";
import { PickTick } from "@/components/studio/panel";
import css from "@/components/studio/studio.module.css";
import { Alert, Disclosure, Field, Input, StickyActions, Textarea, inputClass } from "@/components/ui";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";
import { savePostAction } from "@/server/actions/blog";
import { buildSeoPreview, DESCRIPTION_DISPLAY_MAX, META_DESCRIPTION_MAX, META_TITLE_MAX, TITLE_DISPLAY_MAX } from "@/lib/seo-preview";
import { BLOG_BODY_MAX, BLOG_EXCERPT_MAX, BLOG_TITLE_MAX } from "@/lib/blog-limits";

/** A control that looks like writing on the sheet, with a clear line while focused. */
const paper = "w-full min-h-14 border-0 border-b-[3px] border-transparent bg-transparent px-0 pb-2 placeholder:text-graphite-400 hover:border-graphite-200 focus:border-hue-ink focus:outline-none focus-visible:outline-none aria-[invalid=true]:border-danger-700";
const polaroid =
  "group/pick relative cursor-pointer rounded-xl bg-white p-2 pb-6 shadow-e2 transition-transform duration-300 ease-spring hover:-translate-y-1 hover:rotate-0 has-[:checked]:rotate-0 has-[:checked]:scale-105 has-[:checked]:ring-[3px] has-[:checked]:ring-navy-900 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-accent-600";

export interface PostFormValues {
  title: string;
  slug: string;
  excerpt: string;
  body: string;
  seoTitle: string;
  seoDescription: string;
  coverMediaId: string;
}

export interface CoverChoice {
  id: string;
  thumbUrl: string;
  label: string;
}

export function PostEditor({
  storeId,
  postId,
  initial,
  covers,
  slugLocked,
  previewHref,
  publicUrlBase,
  notice,
}: {
  storeId: string;
  postId: string | null;
  initial: PostFormValues;
  covers: CoverChoice[];
  slugLocked: boolean;
  previewHref: string | null;
  publicUrlBase: string;
  notice?: string;
}) {
  const [state, form, saves] = useKeptForm(savePostAction);
  // Read by the status panel, so an older saved text is not published by mistake.
  // Counts edits, so text typed while a save is still running stays "unsaved" after that save succeeds.
  const [edits, setEdits] = useState(0);
  const [sent, setSent] = useState(0);
  const [saved, setSaved] = useState({ saves, edits: 0 });
  if (saved.saves !== saves) setSaved({ saves, edits: sent });
  const unsaved = edits !== saved.edits;
  const fe = state.fieldErrors ?? {};
  const [title, setTitle] = useState(initial.title);
  const [excerpt, setExcerpt] = useState(initial.excerpt);
  const [body, setBody] = useState(initial.body);
  const [seoTitle, setSeoTitle] = useState(initial.seoTitle);
  const [seoDesc, setSeoDesc] = useState(initial.seoDescription);
  const [cover, setCover] = useState(initial.coverMediaId);
  const slug = initial.slug;
  const preview = buildSeoPreview({ title: seoTitle, description: seoDesc, url: `${publicUrlBase}/blog/${slug || "your-post"}`, fallbackTitle: title, fallbackDescription: excerpt });
  return (
    <form {...form} onSubmit={(e) => { setSent(edits); form.onSubmit(e); }} onInput={() => setEdits((n) => n + 1)} data-unsaved={unsaved || undefined} className="flex flex-col gap-5" noValidate data-testid="blog-form">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="postId" value={postId ?? ""} />

      {/* The desk */}
      <div className="relative rounded-[var(--radius-panel)] bg-hue-soft px-3 pb-4 pt-12 sm:px-8 sm:pb-9 sm:pt-14">
        <span aria-hidden="true" className="absolute left-5 top-5 flex items-center gap-2 sm:left-8">
          <span className="h-3 w-24 rounded-full bg-hue" />
          <span className="h-3 w-3 rounded-full bg-navy-900" />
        </span>
        <Scene name="writing" className="absolute right-2 top-[-0.75rem] h-20 sm:right-6 sm:h-24" />
        <div className="relative">
          <span aria-hidden="true" className="absolute inset-0 rotate-[1.2deg] rounded-[1.25rem] bg-white/70 shadow-e1" />
          <div className="relative flex flex-col gap-6 rounded-[1.25rem] bg-white px-4 py-6 shadow-e3 sm:px-10 sm:py-10">
      <Field label="Title" name="title" error={fe.title} hint={`${title.length} of ${BLOG_TITLE_MAX} characters.`}>
        <Input name="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={BLOG_TITLE_MAX} invalid={!!fe.title} autoComplete="off" placeholder="Give it a headline" className={`${paper} text-[clamp(1.5rem,1.1rem+1.6vw,2rem)] font-bold leading-tight tracking-[-0.04em] text-navy-900`} />
      </Field>
      <Field label="Short summary" name="excerpt" error={fe.excerpt} hint={`${excerpt.length} of ${BLOG_EXCERPT_MAX} characters. Shown in the blog list and as the fallback search description.`}>
        <Textarea name="excerpt" rows={2} value={excerpt} onChange={(e) => setExcerpt(e.target.value)} maxLength={BLOG_EXCERPT_MAX} invalid={!!fe.excerpt} className={`!rounded-none !border-0 !border-b-2 !border-dashed !border-graphite-300 !px-0 !shadow-none !text-lg !leading-7 hover:!border-hue focus:!border-hue-ink focus:!ring-0`} />
      </Field>
      <Field
        label="Post text"
        name="body"
        error={fe.body}
        hint={
          <>
            {body.length} of {BLOG_BODY_MAX} characters. Formatting: <code># Heading</code>, <code>## Sub heading</code>, <code>- list item</code>, <code>1. numbered item</code>, <code>&gt; quote</code>,{" "}
            <code>**bold**</code>, <code>*italic*</code>, <code>[text](https://link)</code>. A blank line starts a new paragraph. HTML is not supported.
          </>
        }
      >
        <Textarea name="body" rows={15} value={body} onChange={(e) => setBody(e.target.value)} maxLength={BLOG_BODY_MAX} invalid={!!fe.body} className={`${css.lined} !rounded-none !border-0 !px-0 !text-[1.0625rem] !leading-8 !shadow-none focus:!ring-0`} />
      </Field>

          </div>
        </div>
      </div>

      <fieldset className="hue-marigold min-w-0 rounded-[var(--radius-panel)] bg-hue-soft p-5 sm:p-6" data-testid="cover-picker">
        <legend className="sr-only">Cover photo (optional)</legend>
        <p aria-hidden="true" className="text-xl font-bold tracking-[-0.025em] text-navy-900">Cover photo (optional)</p>
        {covers.length === 0 ? (
          <p className="mt-1 text-sm text-graphite-700">No photos in your media library yet. Upload photos from a product, then choose one here.</p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-4">
            <label className={`${polaroid} flex flex-col`}>
              <input type="radio" name="coverMediaId" value="" checked={cover === ""} onChange={() => setCover("")} className="sr-only" />
              <span className="flex h-24 w-24 items-center justify-center rounded-md border-2 border-dashed border-graphite-300 text-sm font-semibold text-graphite-700">None</span>
              <PickTick />
            </label>
            {covers.map((c) => (
              <label key={c.id} className={`${polaroid} odd:rotate-2 even:-rotate-2`}>
                <input type="radio" name="coverMediaId" value={c.id} checked={cover === c.id} onChange={() => setCover(c.id)} className="sr-only" />
                {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized rendition from our own media route */}
                <img src={c.thumbUrl} alt={c.label} width={96} height={96} className="h-24 w-24 rounded-md object-cover" />
                <PickTick />
              </label>
            ))}
          </div>
        )}
        {fe.coverMediaId && <p className="mt-2 text-xs font-medium text-danger-700" role="alert">{fe.coverMediaId}</p>}
      </fieldset>

      <div className="rounded-[var(--radius-panel)] bg-white p-5 shadow-e2 sm:p-6">
      <Field
        label="Address"
        name="slug"
        error={fe.slug}
        hint={slugLocked ? "The address cannot change after a post was published." : "Optional. Lowercase letters, numbers and hyphens. Empty = made from the title."}
      >
        <Input name="slug" defaultValue={slug} maxLength={80} invalid={!!fe.slug} autoComplete="off" autoCapitalize="none" spellCheck={false} readOnly={slugLocked} />
      </Field>
      </div>

      <Disclosure summary="Search engine settings (optional)" className="!rounded-[var(--radius-card)] shadow-e1">
        <div className="flex flex-col gap-4">
          <section aria-label="Search result preview" className="rounded-[var(--radius-card)] bg-hue-soft p-4" data-testid="blog-seo-preview">
            <div className="mb-1 text-xs font-medium text-graphite-700">How this post may look in search results (an approximation; search engines decide)</div>
            <div className="truncate text-xs text-graphite-700">{preview.displayUrl}</div>
            <div className="break-words text-lg leading-snug text-info-700">{preview.title}</div>
            <div className="break-words text-sm text-graphite-700">{preview.description}</div>
          </section>
          <Field label="Search title" name="seoTitle" error={fe.seoTitle} hint={<span data-testid="seo-title-count">{seoTitle.length} of {META_TITLE_MAX} characters. Around {TITLE_DISPLAY_MAX} usually fit. Empty = the post title.</span>}>
            <Input name="seoTitle" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} maxLength={META_TITLE_MAX} invalid={!!fe.seoTitle} autoComplete="off" />
          </Field>
          <Field label="Search description" name="seoDescription" error={fe.seoDescription} hint={<span data-testid="seo-desc-count">{seoDesc.length} of {META_DESCRIPTION_MAX} characters. Around {DESCRIPTION_DISPLAY_MAX} usually fit. Empty = the short summary.</span>}>
            <textarea id="seoDescription" name="seoDescription" rows={3} value={seoDesc} onChange={(e) => setSeoDesc(e.target.value)} maxLength={META_DESCRIPTION_MAX} aria-invalid={fe.seoDescription ? true : undefined} className={`${inputClass(!!fe.seoDescription)} py-2`} />
          </Field>
        </div>
      </Disclosure>

      {notice && !state.message && <Alert tone="success">{notice}</Alert>}
      {state.message && !(state.ok && unsaved) && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <StickyActions className="max-md:!-mx-4 max-md:!px-4 md:items-center">
        {previewHref && (
          <a href={previewHref} target="_blank" rel="noopener" data-testid="blog-preview-link" className="inline-flex min-h-11 items-center justify-center gap-2 text-sm font-semibold text-accent-700 underline-offset-4 hover:underline">
            <Icon name="preview" size="sm" /> Preview (opens in a new tab)
          </a>
        )}
        <SubmitButton pendingLabel="Saving…">{postId ? "Save changes" : "Create draft"}</SubmitButton>
      </StickyActions>
    </form>
  );
}
