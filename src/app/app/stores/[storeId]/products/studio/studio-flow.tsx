"use client";

/* eslint-disable @next/next/no-img-element -- stored renditions are already sized; the image optimizer is not used */
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Field, Input, Select, cx, inputClass } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { Icon, StatusGlyph, type IconName } from "@/components/icons";
import { commerceCss as css } from "@/components/commerce/pieces";
import { studioJobStatusMeta } from "@/lib/studio-status";
import {
  completeStudioDraftAction,
  discardStudioDraftAction,
  draftCopyAction,
  retryStudioJobAction,
  runStudioJobAction,
  saveStudioDraftAction,
  startStudioJobAction,
} from "@/server/actions/studio";
import type { MediaView } from "@/server/modules/media";
import type { CopyAvailability, CopyDraft } from "@/server/modules/product-copy";
import type { StudioDraftData } from "@/server/modules/product-studio";
import type { StudioJobView, StudioOptions } from "@/server/modules/studio";

const STEPS = ["Photo", "Pick images", "Details", "Price and stock", "Review"] as const;
const STEP_ICONS: IconName[] = ["preview", "layers", "page", "discounts", "check"];
const PANEL = "flex flex-col gap-4 rounded-[var(--radius-card)] border border-graphite-200 bg-white p-4 shadow-e1 sm:p-6";
const MAX_SIDE = 2400;
const UPLOAD_LIMIT = 8 * 1024 * 1024;

/** Phone photos are large: shrink in the browser first so the upload is quick on mobile data. Falls back to the original file. */
async function prepareFile(file: File): Promise<Blob> {
  if (file.size <= 1.5 * 1024 * 1024 && /^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.9));
    return blob ?? file;
  } catch {
    return file;
  }
}

interface Props {
  storeId: string;
  draftId: string;
  currency: string;
  initial: StudioDraftData;
  initialSource: MediaView | null;
  initialJob: StudioJobView | null;
  initialAiJob: StudioJobView | null;
  options: StudioOptions;
  copy: CopyAvailability;
  categories: { id: string; name: string }[];
  classicHref: string;
  productsHref: string;
}

export function StudioFlow(p: Props) {
  const router = useRouter();
  const [data, setData] = useState<StudioDraftData>(p.initial);
  const [source, setSource] = useState<MediaView | null>(p.initialSource);
  const [job, setJob] = useState<StudioJobView | null>(p.initialJob);
  const [aiJob, setAiJob] = useState<StudioJobView | null>(p.initialAiJob);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [drafting, setDrafting] = useState<"template" | "ai" | null>(null);
  const [draftInfo, setDraftInfo] = useState<Pick<CopyDraft, "label" | "warnings" | "questions" | "note"> | null>(null);
  const [finishing, setFinishing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const step = data.step;

  const patch = useCallback((next: Partial<StudioDraftData>) => setData((d) => ({ ...d, ...next })), []);

  /* Auto-save: every change is written to the draft shortly after the merchant stops typing. */
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSaveState("saving");
    const t = setTimeout(() => {
      void saveStudioDraftAction(p.storeId, p.draftId, data).then((r) => setSaveState(r.ok ? "saved" : "error"));
    }, 700);
    return () => clearTimeout(t);
  }, [data, p.storeId, p.draftId]);

  /* Drives a job: one image per request until the server says there is nothing left. Survives a refresh. */
  const driving = useRef(new Set<string>());
  const drive = useCallback(
    async (start: StudioJobView, set: (j: StudioJobView) => void) => {
      if (driving.current.has(start.id)) return;
      driving.current.add(start.id);
      try {
        let current = start;
        for (let i = 0; i < 20 && current.hasWork; i++) {
          const r = await runStudioJobAction(p.storeId, current.id);
          if (!r.ok) {
            setError(r.message);
            break;
          }
          current = r.data;
          set(current);
        }
      } finally {
        driving.current.delete(start.id);
      }
    },
    [p.storeId],
  );
  useEffect(() => {
    if (job?.hasWork) void drive(job, setJob);
    if (aiJob?.hasWork) void drive(aiJob, setAiJob);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resume once on load
  }, []);

  const goTo = (n: number) => {
    setError(null);
    setFieldErrors({});
    patch({ step: Math.min(5, Math.max(1, n)) });
    requestAnimationFrame(() => heading.current?.focus());
  };

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const blob = await prepareFile(file);
      if (blob.size > UPLOAD_LIMIT) {
        setError("That photo is too large. The limit is 8 MB.");
        return;
      }
      const res = await fetch(`/api/app/stores/${p.storeId}/media`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: blob });
      const json = (await res.json().catch(() => null)) as { ok: boolean; message?: string; media?: MediaView } | null;
      if (!res.ok || !json?.ok || !json.media) {
        setError(json?.message ?? "The photo could not be uploaded. Check your connection and try again.");
        return;
      }
      const media = json.media;
      setSource(media);
      setJob(null);
      setAiJob(null);
      const started = await startStudioJobAction(p.storeId, { sourceAssetId: media.id, idempotencyKey: `enhance-${media.id}`, mode: "local" });
      setData((d) => ({ ...d, sourceAssetId: media.id, jobId: started.ok ? started.data.id : null, aiJobId: null, selected: [], step: 2 }));
      if (started.ok) {
        setJob(started.data);
        void drive(started.data, setJob);
      } else setError(started.message);
      requestAnimationFrame(() => heading.current?.focus());
    } catch {
      setError("The photo could not be uploaded. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  }

  async function startAi() {
    if (!source) return;
    setError(null);
    const r = await startStudioJobAction(p.storeId, { sourceAssetId: source.id, idempotencyKey: `ai-${source.id}-${Date.now()}`, mode: "ai" });
    if (!r.ok) return setError(r.message);
    setAiJob(r.data);
    patch({ aiJobId: r.data.id });
    void drive(r.data, setAiJob);
  }

  async function retry(j: StudioJobView, set: (j: StudioJobView) => void) {
    setError(null);
    const r = await retryStudioJobAction(p.storeId, j.id);
    if (!r.ok) return setError(r.message);
    set(r.data);
    void drive(r.data, set);
  }

  const toggle = (id: string) => patch({ selected: data.selected.includes(id) ? data.selected.filter((x) => x !== id) : data.selected.length >= 12 ? data.selected : [...data.selected, id] });

  async function writeDraft(mode: "template" | "ai") {
    setError(null);
    setDrafting(mode);
    const facts = data.facts.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 8);
    const r = await draftCopyAction(p.storeId, { name: data.name, productType: data.productType, facts, attributes: data.attributes, requestId: `${p.draftId}-${Date.now()}` }, mode);
    setDrafting(null);
    if (!r.ok) {
      setError(r.message);
      setFieldErrors(r.fieldErrors ?? {});
      return;
    }
    const d = r.data;
    patch({
      title: d.title,
      description: d.description,
      features: d.features.join("\n"),
      metaTitle: d.metaTitle,
      metaDescription: d.metaDescription,
      altText: d.altText,
      copyLabel: d.label,
      categoryId: data.categoryId || d.suggestedCategory?.id || "",
    });
    setDraftInfo({ label: d.label, warnings: d.warnings, questions: d.questions, note: d.note });
  }

  async function finish() {
    setError(null);
    setFieldErrors({});
    setFinishing(true);
    const r = await completeStudioDraftAction(p.storeId, p.draftId, data);
    if (!r.ok) {
      setFinishing(false);
      setError(r.message);
      setFieldErrors(r.fieldErrors ?? {});
      return;
    }
    router.push(`${p.productsHref}/${r.data.productId}?created=1`);
  }

  async function discard() {
    if (!window.confirm("Discard this draft? Photos you did not use are deleted.")) return;
    await discardStudioDraftAction(p.storeId, p.draftId);
    router.push(p.productsHref);
  }

  const candidates: { media: MediaView; label: string; caption: string }[] = [
    ...(source ? [{ media: source, label: "Original photo", caption: "Your photo, unchanged" }] : []),
    ...[job, aiJob].flatMap((j) => (j ? j.items.filter((i) => i.result).map((i) => ({ media: i.result!, label: j.resultLabel, caption: i.label })) : [])),
  ];
  const chosen = candidates.filter((c) => data.selected.includes(c.media.id));
  const canNext = step === 1 ? !!source : step === 2 ? data.selected.length > 0 : step === 3 ? (data.title.trim() || data.name.trim()).length >= 2 : step === 4 ? data.price.trim().length > 0 : true;
  const nextHint = step === 1 ? "Add a photo to continue." : step === 2 ? "Choose at least one image to continue." : step === 3 ? "Enter a product name to continue." : step === 4 ? "Enter a price to continue." : "";

  return (
    <div className="hue-teal mx-auto flex w-full max-w-4xl flex-col gap-5" data-testid="studio-flow">
      <ol className="relative flex" aria-label="Steps">
        <li aria-hidden="true" className="absolute left-[10%] right-[10%] top-5 h-1.5 overflow-hidden rounded-full bg-graphite-200">
          <span className="block h-full rounded-full bg-hue transition-[width] duration-500 ease-spring" style={{ width: `${((step - 1) / 4) * 100}%` }} />
        </li>
        {STEPS.map((label, i) => {
          const n = i + 1;
          const state = n === step ? "current" : n < step ? "done" : "todo";
          return (
            <li key={label} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center text-xs" aria-current={state === "current" ? "step" : undefined}>
              <span className="flex h-11 items-center">
                <span
                  key={state}
                  className={cx(
                    "flex items-center justify-center rounded-full",
                    state === "current" && "h-11 w-11 animate-pop bg-navy-900 text-white shadow-e2",
                    state === "done" && "h-8 w-8 animate-pop bg-hue text-navy-900",
                    state === "todo" && "h-8 w-8 border-2 border-dashed border-graphite-300 bg-white text-graphite-500",
                  )}
                >
                  <Icon name={state === "done" ? "check" : STEP_ICONS[i]!} size={state === "current" ? "md" : "sm"} />
                </span>
              </span>
              <span className={cx("leading-4", state === "current" ? "font-bold text-navy-900" : "text-graphite-600 max-sm:sr-only")}>
                <span className="sr-only">{state === "done" ? "Done: " : state === "current" ? "Current: " : ""}</span>
                {label}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="text-title-lg font-bold text-navy-900 outline-none" data-testid="studio-step-title">
          {STEPS[step - 1]}
        </h2>
        <span className={cx("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium", saveState === "error" ? "bg-danger-50 text-danger-700" : "bg-hue-soft text-hue-ink")} role="status" data-testid="studio-save-state">
          {saveState === "saving" ? "Saving draft…" : saveState === "error" ? "Draft not saved. Check your connection." : "Draft saved"}
        </span>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}

      {step === 1 && (
        <section className="on-dark relative flex animate-rise-in flex-col items-center gap-5 overflow-hidden rounded-[var(--radius-panel)] bg-navy-900 px-4 pb-6 pt-6 text-white sm:px-8 sm:pb-8">
          <span aria-hidden="true" className="absolute left-1/2 top-0 h-80 w-[34rem] -translate-x-1/2 bg-[radial-gradient(ellipse_at_top,rgb(20_184_166/0.45),transparent_68%)]" />
          <div aria-hidden={!source} className="relative flex aspect-square w-full max-w-44 items-center justify-center sm:max-w-60">
            {["left-0 top-0 rounded-tl-3xl border-l-4 border-t-4", "right-0 top-0 rounded-tr-3xl border-r-4 border-t-4", "bottom-0 left-0 rounded-bl-3xl border-b-4 border-l-4", "bottom-0 right-0 rounded-br-3xl border-b-4 border-r-4"].map((c) => (
              <span key={c} aria-hidden="true" className={cx("absolute h-12 w-12 border-hue", c)} />
            ))}
            {source ? (
              <img src={source.previewUrl} alt="Your uploaded photo" width={source.width} height={source.height} className="h-[84%] w-[84%] animate-pop rounded-3xl object-cover" />
            ) : (
              <>
                <span className={cx(css.scan, "absolute left-[8%] right-[8%] h-0.5 rounded-full bg-hue opacity-80 shadow-[0_0_18px_4px_rgb(20_184_166/0.6)]")} />
                <svg viewBox="0 0 120 120" className="art h-3/5 w-3/5">
                  <g className="animate-bob">
                    <path d="M38 34 22 46l8 16 10-5v35a6 6 0 0 0 6 6h28a6 6 0 0 0 6-6V57l10 5 8-16-16-12-10-6a12 12 0 0 1-24 0z" fill="#fff" />
                    <circle cx="51" cy="66" r="3.4" fill="#0b1b33" className="animate-blink" />
                    <circle cx="69" cy="66" r="3.4" fill="#0b1b33" className="animate-blink" />
                    <path d="M54 76q6 5 12 0" fill="none" stroke="#0b1b33" strokeWidth="3" strokeLinecap="round" />
                  </g>
                  <path d="M98 18l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#ffb52e" className="animate-twinkle" />
                  <circle cx="18" cy="88" r="4" fill="#ff6a4d" className="animate-twinkle [animation-delay:800ms]" />
                </svg>
              </>
            )}
          </div>
          <p className="relative max-w-md text-center text-[0.9375rem] text-white/85">
            {source ? "Photo added. Choose another to replace it." : "Take one clear photo of the product in good light, or choose one you already have. JPEG, PNG or WebP, up to 8 MB."}
          </p>
          <div className="relative grid w-full max-w-lg gap-3 sm:grid-cols-2">
            <label className={cx("relative flex min-h-20 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-3xl bg-hue px-4 text-center text-lg font-bold text-navy-950 transition-transform duration-200 ease-spring focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-white hover:-translate-y-0.5 active:scale-[0.96]", uploading && "pointer-events-none opacity-60")}>
              Take a photo
              <span className="text-xs font-medium">Opens your camera on a phone</span>
              <input type="file" accept="image/*" capture="environment" className="absolute inset-0 cursor-pointer opacity-0" disabled={uploading} onChange={(e) => void onFile(e.target.files?.[0])} data-testid="studio-camera-input" />
            </label>
            <label className={cx("relative flex min-h-20 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-3xl border-2 border-white/35 px-4 text-center text-lg font-bold text-white transition-transform duration-200 ease-spring focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-white hover:-translate-y-0.5 hover:bg-white/10 active:scale-[0.96]", uploading && "pointer-events-none opacity-60")}>
              Choose a photo
              <span className="text-xs font-medium text-white/80">From your gallery or files</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="absolute inset-0 cursor-pointer opacity-0" disabled={uploading} onChange={(e) => void onFile(e.target.files?.[0])} data-testid="studio-file-input" />
            </label>
          </div>
          {uploading && (
            <p className="relative flex items-center gap-2 text-sm" role="status" data-testid="studio-uploading">
              <StatusGlyph icon="spinner" size="md" /> Uploading and checking your photo…
            </p>
          )}
          <p className="relative text-sm text-white/80">
            Prefer the plain form? <Link href={p.classicHref} className="inline-flex min-h-11 items-center font-semibold text-white underline underline-offset-4 md:min-h-0">Edit all fields</Link>
          </p>
        </section>
      )}

      {step === 2 && (
        <section className="flex flex-col gap-4">
          <p className="text-sm text-graphite-700">
            Tap the images you want on the product page. Your original is always kept. <strong>Enhanced</strong> images are real edits of your photo (crop, light, backdrop), not AI.
          </p>
          {job && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-graphite-700" data-testid="studio-job-status">
              <StatusBadge meta={studioJobStatusMeta[job.status]} />
              <span>
                {job.counts.completed} of {job.counts.total} enhanced images ready{job.counts.failed ? `, ${job.counts.failed} could not be made` : ""}.
              </span>
              {(job.status === "failed" || job.status === "partially_completed") && (
                <Button variant="secondary" size="sm" onClick={() => void retry(job, setJob)}>Try again</Button>
              )}
            </div>
          )}
          <ul className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4" data-testid="studio-candidates">
            {candidates.map((c) => {
              const on = data.selected.includes(c.media.id);
              return (
                <li key={c.media.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(c.media.id)}
                    data-testid="studio-candidate"
                    data-kind={c.media.kind}
                    className={cx("group relative block w-full overflow-hidden rounded-[1.25rem] bg-white text-left ring-inset transition-[transform,box-shadow] duration-300 ease-spring active:scale-95", on ? "-translate-y-1 shadow-e3 outline outline-[3px] outline-accent-600" : "shadow-e1 outline outline-1 outline-graphite-200 hover:-translate-y-0.5 hover:shadow-e2")}
                  >
                    <img src={c.media.previewUrl} alt={`${c.label}: ${c.caption}`} width={c.media.width} height={c.media.height} loading="lazy" className="aspect-square w-full bg-graphite-100 object-contain" />
                    <span className="flex flex-col gap-0.5 px-3 py-2.5">
                      <span className="text-xs font-semibold text-navy-900">{c.label}</span>
                      <span className="text-xs text-graphite-700">{c.caption}</span>
                    </span>
                    <span key={String(on)} className={cx("absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full border-2", on ? "animate-pop border-accent-600 bg-accent-700 text-white" : "border-graphite-300 bg-white text-transparent")} aria-hidden="true"><Icon name="check" size="sm" /></span>
                  </button>
                </li>
              );
            })}
            {job?.items.filter((i) => !i.result).map((i) => (
              <li key={i.id} className="flex aspect-square flex-col items-center justify-center gap-2 rounded-[1.25rem] border-2 border-dashed border-hue bg-hue-soft p-3 text-center text-xs font-medium text-hue-ink" data-testid="studio-pending">
                {i.status === "failed" ? "Could not make this one" : <><StatusGlyph icon="spinner" size="md" /> Making: {i.label}</>}
              </li>
            ))}
          </ul>
          <p key={data.selected.length} className={cx(css.bump, "w-fit rounded-full bg-hue-soft px-3.5 py-1.5 text-sm font-bold text-hue-ink")} data-testid="studio-selected-count">{data.selected.length} selected</p>

          <div className="hue-violet rounded-[var(--radius-card)] bg-hue-soft p-4 sm:p-5" data-testid="studio-ai-panel">
            <h3 className="flex items-center gap-2 font-bold text-navy-900"><Icon name="ai" className="text-hue-ink" /> AI scenes <span className="font-normal text-graphite-700">· {p.options.industryName}</span></h3>
            <ul className="mt-3 grid gap-2 text-sm text-graphite-700 sm:grid-cols-2">
              {p.options.ai.directions.map((d) => (
                <li key={d.key} className="rounded-2xl bg-white px-3.5 py-2.5"><span className="font-medium text-graphite-900">{d.label}.</span> {d.description}</li>
              ))}
            </ul>
            {p.options.ai.configured ? (
              <div className="mt-3 flex flex-col gap-2">
                <p className="text-xs text-graphite-700">Your photo is sent to your AI provider. Results are labelled “AI generated”. A model can change details, so compare each result with your original before choosing it.</p>
                {aiJob && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <StatusBadge meta={studioJobStatusMeta[aiJob.status]} />
                    <span>{aiJob.counts.completed} of {aiJob.counts.total} AI images ready.</span>
                    {aiJob.attentionReason && <span className="text-warning-700">{aiJob.attentionReason}</span>}
                    {["failed", "partially_completed", "needs_attention"].includes(aiJob.status) && <Button variant="secondary" size="sm" onClick={() => void retry(aiJob, setAiJob)}>Try again</Button>}
                  </div>
                )}
                {!aiJob && <div><Button variant="secondary" onClick={() => void startAi()} data-testid="studio-ai-start">Make AI images</Button></div>}
              </div>
            ) : (
              <p className="mt-3 text-sm text-warning-700" data-testid="studio-ai-needs-key">Needs AI key. AI scenes are off until an AI key that supports images is added for your organization. Nothing is sent anywhere.</p>
            )}
          </div>
        </section>
      )}

      {step === 3 && (
        <section className={cx(PANEL, "animate-rise-in")}>
          <p className="text-sm text-graphite-700">Tell us the facts. The draft uses only what you type here; anything you leave out is asked, never guessed.</p>
          <Field label="Product name" name="name" error={fieldErrors.name}>
            <Input name="name" value={data.name} onChange={(e) => patch({ name: e.target.value })} maxLength={120} placeholder="e.g. Blue block-print kurta" invalid={!!fieldErrors.name} />
          </Field>
          <Field label="What is it?" name="productType" hint="One or two words, e.g. Kurta, Saree, T-shirt.">
            <Input name="productType" value={data.productType} onChange={(e) => patch({ productType: e.target.value })} maxLength={60} />
          </Field>
          {p.copy.attributeDefs.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2" data-testid="studio-attributes">
              {p.copy.attributeDefs.map((a) => (
                <Field key={a.key} label={a.label} name={`attr-${a.key}`} hint={a.question}>
                  {a.options ? (
                    <Select name={`attr-${a.key}`} value={data.attributes[a.key] ?? ""} onChange={(e) => patch({ attributes: { ...data.attributes, [a.key]: e.target.value } })}>
                      <option value="">Not sure yet</option>
                      {a.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </Select>
                  ) : (
                    <Input name={`attr-${a.key}`} value={data.attributes[a.key] ?? ""} onChange={(e) => patch({ attributes: { ...data.attributes, [a.key]: e.target.value } })} maxLength={120} placeholder={a.placeholder} />
                  )}
                </Field>
              ))}
            </div>
          )}
          <Field label="Other facts (one per line)" name="facts" hint="Only things that are true, e.g. Hand block printed, Side pockets.">
            <textarea id="facts" name="facts" rows={3} value={data.facts} onChange={(e) => patch({ facts: e.target.value })} maxLength={1500} className={`${inputClass()} py-2`} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => void writeDraft("template")} disabled={drafting !== null} data-testid="studio-draft-template">
              {drafting === "template" ? "Writing…" : "Write a template draft"}
            </Button>
            {p.copy.aiConfigured ? (
              <Button variant="secondary" onClick={() => void writeDraft("ai")} disabled={drafting !== null} data-testid="studio-draft-ai">
                {drafting === "ai" ? "Writing…" : "Write with AI"}
              </Button>
            ) : (
              <span className="text-xs text-graphite-500" data-testid="studio-copy-needs-key">AI wording: Needs AI key</span>
            )}
          </div>

          {(data.copyLabel || draftInfo) && (
            <div className="flex flex-col gap-2" data-testid="studio-draft-info">
              <span className="inline-flex w-fit animate-pop rounded-full bg-hue-soft px-3 py-1 text-xs font-semibold text-hue-ink" data-testid="studio-draft-label">{draftInfo?.label ?? data.copyLabel}</span>
              {draftInfo?.note && <Alert tone="info">{draftInfo.note}</Alert>}
              {draftInfo && draftInfo.warnings.length > 0 && (
                <Alert tone="warning" title="Check before saving">
                  <ul className="list-disc pl-4">{draftInfo.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                </Alert>
              )}
              {draftInfo && draftInfo.questions.length > 0 && (
                <Alert tone="info" title="Not filled in, because only you know">
                  <ul className="list-disc pl-4">{draftInfo.questions.map((q) => <li key={q}>{q}</li>)}</ul>
                </Alert>
              )}
            </div>
          )}

          <Field label="Title" name="title" error={fieldErrors.title}>
            <Input name="title" value={data.title} onChange={(e) => patch({ title: e.target.value })} maxLength={120} invalid={!!fieldErrors.title} />
          </Field>
          <Field label="Description" name="description">
            <textarea id="description" name="description" rows={5} value={data.description} onChange={(e) => patch({ description: e.target.value })} maxLength={5000} className={`${inputClass()} py-2`} />
          </Field>
          <Field label="Features (one per line)" name="features">
            <textarea id="features" name="features" rows={3} value={data.features} onChange={(e) => patch({ features: e.target.value })} maxLength={1500} className={`${inputClass()} py-2`} />
          </Field>
          <Field label="Category" name="categoryId">
            <Select name="categoryId" value={data.categoryId} onChange={(e) => patch({ categoryId: e.target.value })}>
              <option value="">No category</option>
              {p.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Search title" name="metaTitle" hint="Shown in search results. Up to 70 characters.">
            <Input name="metaTitle" value={data.metaTitle} onChange={(e) => patch({ metaTitle: e.target.value })} maxLength={70} />
          </Field>
          <Field label="Search description" name="metaDescription" hint="Up to 170 characters.">
            <textarea id="metaDescription" name="metaDescription" rows={2} value={data.metaDescription} onChange={(e) => patch({ metaDescription: e.target.value })} maxLength={170} className={`${inputClass()} py-2`} />
          </Field>
          <Field label="Image description" name="altText" hint="Read aloud to shoppers who cannot see the photo. If empty, the product name is used.">
            <Input name="altText" value={data.altText} onChange={(e) => patch({ altText: e.target.value })} maxLength={160} />
          </Field>
        </section>
      )}

      {step === 4 && (
        <section className={cx(PANEL, "animate-rise-in")}>
          <Field label={`Price (${p.currency})`} name="price" error={fieldErrors.price} hint="For example 499.00. No symbols.">
            <Input name="price" inputMode="decimal" value={data.price} onChange={(e) => patch({ price: e.target.value })} placeholder="0.00" invalid={!!fieldErrors.price} className={cx(inputClass(!!fieldErrors.price), "!min-h-16 !text-3xl font-extrabold tracking-tight tabular")} />
          </Field>
          {data.variants.length === 0 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Stock on hand" name="stock" error={fieldErrors.stock} hint="How many you have now.">
                <Input name="stock" inputMode="numeric" value={data.stock} onChange={(e) => patch({ stock: e.target.value })} placeholder="0" invalid={!!fieldErrors.stock} />
              </Field>
              <Field label="SKU (optional)" name="sku" hint="Your stock code. Leave empty to generate one.">
                <Input name="sku" value={data.sku} onChange={(e) => patch({ sku: e.target.value })} maxLength={64} className={`${inputClass()} font-mono`} />
              </Field>
            </div>
          ) : (
            <ul className="flex flex-col gap-3" data-testid="studio-variants">
              {data.variants.map((v, i) => {
                const set = (k: keyof typeof v, val: string) => patch({ variants: data.variants.map((x, j) => (j === i ? { ...x, [k]: val } : x)) });
                return (
                  <li key={i} className="grid animate-rise-in gap-2 rounded-[1.25rem] bg-hue-soft p-3 sm:grid-cols-2">
                    <input aria-label={`Option ${i + 1} name`} value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="Name, e.g. M / Blue" className={inputClass()} />
                    <input aria-label={`Option ${i + 1} SKU`} value={v.sku} onChange={(e) => set("sku", e.target.value)} placeholder="SKU" className={`${inputClass()} font-mono`} />
                    <input aria-label={`Option ${i + 1} details`} value={v.options} onChange={(e) => set("options", e.target.value)} placeholder="Size: M, Colour: Blue" className={inputClass()} />
                    <div className="grid grid-cols-2 gap-2">
                      <input aria-label={`Option ${i + 1} stock`} inputMode="numeric" value={v.stock} onChange={(e) => set("stock", e.target.value)} placeholder="Stock" className={inputClass()} />
                      <input aria-label={`Option ${i + 1} price`} inputMode="decimal" value={v.price} onChange={(e) => set("price", e.target.value)} placeholder="Price (optional)" className={inputClass()} />
                    </div>
                    <div className="sm:col-span-2"><Button variant="ghost" size="sm" onClick={() => patch({ variants: data.variants.filter((_, j) => j !== i) })}>Remove option</Button></div>
                  </li>
                );
              })}
            </ul>
          )}
          {fieldErrors.variants && <p className="text-xs font-medium text-danger-700" role="alert">{fieldErrors.variants}</p>}
          <div>
            <Button variant="secondary" onClick={() => patch({ variants: [...data.variants, { title: "", sku: "", options: "", price: "", stock: "" }] })} disabled={data.variants.length >= 30} data-testid="studio-add-variant">
              {data.variants.length === 0 ? "Sells in sizes or colours? Add options" : "Add another option"}
            </Button>
          </div>
          <Field label="After saving" name="status" hint="A draft is hidden from shoppers until you make it active.">
            <Select name="status" value={data.status} onChange={(e) => patch({ status: e.target.value as "draft" | "active" })}>
              <option value="draft">Keep as a draft</option>
              <option value="active">Make it active (visible when the store is open)</option>
            </Select>
          </Field>
        </section>
      )}

      {step === 5 && (
        <section className={cx(PANEL, "animate-rise-in")} data-testid="studio-review">
          <p className="text-sm text-graphite-700">Nothing is saved to your catalogue until you press Save product.</p>
          <div className="grid gap-5 sm:grid-cols-[16rem_1fr] sm:items-start">
            <ul className="stagger grid grid-cols-3 gap-2">
              {chosen.map((c, i) => (
                <li key={c.media.id} className={cx("relative", i === 0 && "col-span-3")}>
                  <img src={i === 0 ? c.media.previewUrl : c.media.thumbUrl} alt={`${c.label}: ${c.caption}`} width={c.media.width} height={c.media.height} className="aspect-square w-full rounded-[1.25rem] bg-graphite-100 object-cover" />
                  <span className="absolute bottom-1.5 left-1.5 rounded-full bg-white/95 px-2 py-0.5 text-[0.6875rem] font-medium text-graphite-900">{c.label}</span>
                </li>
              ))}
            </ul>
            <dl className="flex min-w-0 flex-col gap-3">
              <div><dt className="sr-only">Title</dt><dd className="break-words text-xl font-bold tracking-tight text-navy-900">{data.title || data.name || "Not set"}</dd></div>
              <div><dt className="sr-only">Price</dt><dd className="text-3xl font-extrabold tracking-tight text-navy-900 tabular">{data.price ? `${data.price} ${p.currency}` : "Not set"}</dd></div>
              <div className="flex flex-wrap gap-2">
                <div className="rounded-2xl bg-hue-soft px-3.5 py-2"><dt className="text-xs font-medium text-hue-ink">Stock</dt><dd className="font-bold text-navy-900">{data.variants.length ? `${data.variants.length} option${data.variants.length === 1 ? "" : "s"}` : data.stock || "0"}</dd></div>
                <div className="rounded-2xl bg-hue-soft px-3.5 py-2"><dt className="text-xs font-medium text-hue-ink">After saving</dt><dd className="font-bold text-navy-900">{data.status === "active" ? "Active" : "Draft"}</dd></div>
              </div>
              <div><dt className="text-xs font-medium text-graphite-600">Description{data.copyLabel ? ` (${data.copyLabel}, edited by you)` : ""}</dt><dd className="mt-0.5 whitespace-pre-line break-words text-sm text-graphite-900">{data.description || "None"}</dd></div>
            </dl>
          </div>
          {Object.keys(fieldErrors).length > 0 && (
            <Alert tone="danger" title="Fix these first">
              <ul className="list-disc pl-4">{Object.entries(fieldErrors).map(([k, v]) => <li key={k}>{v}</li>)}</ul>
            </Alert>
          )}
          <div><Button variant="danger" size="sm" onClick={() => void discard()}>Discard this draft</Button></div>
        </section>
      )}

      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 rounded-full border border-graphite-200 bg-white/95 p-2 shadow-e3 backdrop-blur-xl md:bottom-6 md:mr-40" data-testid="studio-actions">
        <div className="flex w-full items-center gap-2 [&_button]:rounded-full">
          <Button variant="secondary" onClick={() => goTo(step - 1)} disabled={step === 1 || finishing}>Back</Button>
          <span className="min-w-0 flex-1 px-1 text-center text-xs leading-4 text-graphite-700" aria-live="polite">{!canNext ? nextHint : ""}</span>
          {step < 5 ? (
            <Button onClick={() => goTo(step + 1)} disabled={!canNext || uploading} data-testid="studio-next" className="min-w-28">Continue</Button>
          ) : (
            <Button onClick={() => void finish()} disabled={finishing} data-testid="studio-save" className="min-w-28">
              {finishing ? "Saving…" : "Save product"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
