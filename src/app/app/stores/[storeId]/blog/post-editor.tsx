"use client";

import { useActionState, useState } from "react";
import { Alert, Disclosure, Field, Input, Textarea, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { savePostAction } from "@/server/actions/blog";
import { buildSeoPreview, DESCRIPTION_DISPLAY_MAX, META_DESCRIPTION_MAX, META_TITLE_MAX, TITLE_DISPLAY_MAX } from "@/lib/seo-preview";
import { BLOG_BODY_MAX, BLOG_EXCERPT_MAX, BLOG_TITLE_MAX } from "@/lib/blog-limits";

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
  const [state, action] = useActionState(savePostAction, { ok: false });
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
    <form action={action} className="flex flex-col gap-5" noValidate data-testid="blog-form">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="postId" value={postId ?? ""} />

      <Field label="Title" name="title" error={fe.title} hint={`${title.length} of ${BLOG_TITLE_MAX} characters.`}>
        <Input name="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={BLOG_TITLE_MAX} invalid={!!fe.title} autoComplete="off" />
      </Field>
      <Field
        label="Address"
        name="slug"
        error={fe.slug}
        hint={slugLocked ? "The address cannot change after a post was published." : "Optional. Lowercase letters, numbers and hyphens. Empty = made from the title."}
      >
        <Input name="slug" defaultValue={slug} maxLength={80} invalid={!!fe.slug} autoComplete="off" autoCapitalize="none" spellCheck={false} readOnly={slugLocked} />
      </Field>
      <Field label="Short summary" name="excerpt" error={fe.excerpt} hint={`${excerpt.length} of ${BLOG_EXCERPT_MAX} characters. Shown in the blog list and as the fallback search description.`}>
        <Textarea name="excerpt" rows={2} value={excerpt} onChange={(e) => setExcerpt(e.target.value)} maxLength={BLOG_EXCERPT_MAX} invalid={!!fe.excerpt} />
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
        <Textarea name="body" rows={14} value={body} onChange={(e) => setBody(e.target.value)} maxLength={BLOG_BODY_MAX} invalid={!!fe.body} className="font-mono text-[0.9375rem]" />
      </Field>

      <fieldset className="flex flex-col gap-2" data-testid="cover-picker">
        <legend className="text-sm font-medium text-graphite-900">Cover photo (optional)</legend>
        {covers.length === 0 ? (
          <p className="text-[0.8125rem] text-graphite-500">No photos in your media library yet. Upload photos from a product, then choose one here.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-graphite-300 bg-white px-3 text-sm">
              <input type="radio" name="coverMediaId" value="" checked={cover === ""} onChange={() => setCover("")} /> None
            </label>
            {covers.map((c) => (
              <label key={c.id} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-graphite-300 bg-white p-1.5 text-xs has-[:checked]:border-accent-600 has-[:checked]:ring-2 has-[:checked]:ring-accent-600/30">
                <input type="radio" name="coverMediaId" value={c.id} checked={cover === c.id} onChange={() => setCover(c.id)} />
                {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized rendition from our own media route */}
                <img src={c.thumbUrl} alt={c.label} width={44} height={44} className="h-11 w-11 rounded object-cover" />
              </label>
            ))}
          </div>
        )}
        {fe.coverMediaId && <p className="text-xs font-medium text-danger-700" role="alert">{fe.coverMediaId}</p>}
      </fieldset>

      <Disclosure summary="Search engine settings (optional)" className="rounded-md border border-graphite-200 bg-white p-3">
        <div className="flex flex-col gap-4">
          <section aria-label="Search result preview" className="rounded-md border border-graphite-200 bg-white p-3" data-testid="blog-seo-preview">
            <div className="mb-1 text-xs font-medium text-graphite-500">How this post may look in search results (an approximation; search engines decide)</div>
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
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingLabel="Saving…">{postId ? "Save changes" : "Create draft"}</SubmitButton>
        {previewHref && (
          <a href={previewHref} target="_blank" rel="noopener" data-testid="blog-preview-link" className="inline-flex min-h-11 items-center text-sm font-medium text-accent-700 underline md:min-h-9">
            Preview (opens in a new tab)
          </a>
        )}
      </div>
    </form>
  );
}
