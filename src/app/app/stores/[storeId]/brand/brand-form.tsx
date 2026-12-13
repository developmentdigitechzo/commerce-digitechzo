"use client";

import { useActionState, useEffect, useState } from "react";
import { saveBrandAction, type BrandFormState } from "@/server/actions/brand";
import { Alert, Card, Disclosure, Field, Input, Select, SectionTitle, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { StatusGlyph } from "@/components/icons";
import { BRAND_VOICES, CONTENT_LANGUAGES, LIMITS, type BrandProfileContent } from "@/lib/brand-profile";
import { ChipInput } from "./chip-input";
import { ColourList } from "./colour-list";
import { S } from "./strings";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function BrandForm({
  storeId,
  initial,
  version,
  saved,
  canManage,
}: {
  storeId: string;
  initial: BrandProfileContent;
  version: number;
  saved: boolean;
  canManage: boolean;
}) {
  const [state, action] = useActionState<BrandFormState, FormData>(saveBrandAction, { ok: false });
  const [draft, setDraft] = useState<BrandProfileContent>(initial);
  const [baseline, setBaseline] = useState<BrandProfileContent>(initial);
  const [baseVersion, setBaseVersion] = useState(version);
  const [wasSaved, setWasSaved] = useState(saved);
  const set = <K extends keyof BrandProfileContent>(k: K, v: BrandProfileContent[K]) => setDraft((d) => ({ ...d, [k]: v }));

  // The server page re-renders after every save or restore (revalidatePath); its normalised content
  // becomes both the form and the "saved" baseline, so the unsaved marker is always truthful.
  useEffect(() => {
    setDraft(initial);
    setBaseline(initial);
    setBaseVersion(version);
    setWasSaved(saved);
  }, [initial, version, saved]);

  const dirty = !same(draft, baseline);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const fe = state.fieldErrors ?? {};
  const ro = !canManage;
  const textarea = (name: keyof BrandProfileContent, max: number, rows = 3) => (
    <textarea
      id={name}
      name={name}
      rows={rows}
      maxLength={max}
      disabled={ro}
      value={String(draft[name] ?? "")}
      aria-invalid={fe[name] ? true : undefined}
      onChange={(e) => set(name, e.target.value as never)}
      className={`${inputClass(!!fe[name])} py-2`}
    />
  );
  const status = dirty ? S.statusUnsaved : wasSaved ? S.statusSaved : S.statusNever;

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="expectedVersion" value={baseVersion} />

      <Card>
        <div className="flex flex-col gap-4 px-4 py-4">
          <SectionTitle icon="storefront">{S.basics}</SectionTitle>
          <Field label={S.brandName} name="brandName" error={fe.brandName}>
            <Input name="brandName" value={draft.brandName} maxLength={LIMITS.brandName} disabled={ro} invalid={!!fe.brandName} onChange={(e) => set("brandName", e.target.value)} />
          </Field>
          <Field label={S.description} name="description" error={fe.description} hint={S.descriptionHint}>
            {textarea("description", LIMITS.description, 4)}
          </Field>
          <Field label={S.industry} name="industry" error={fe.industry} hint={S.industryHint}>
            <Input name="industry" value={draft.industry ?? ""} maxLength={LIMITS.industry} disabled={ro} invalid={!!fe.industry} onChange={(e) => set("industry", e.target.value || null)} />
          </Field>
        </div>
      </Card>

      <Card>
        <div className="flex flex-col gap-4 px-4 py-4">
          <fieldset disabled={ro}>
            <legend className="mb-2 text-sm font-semibold text-navy-900">{S.voiceTitle}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {BRAND_VOICES.map((v) => (
                <label
                  key={v}
                  className="relative flex min-h-14 cursor-pointer flex-col justify-center rounded-md border border-graphite-300 bg-white px-3 py-2 has-[:checked]:border-accent-600 has-[:checked]:ring-2 has-[:checked]:ring-accent-600 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-600"
                >
                  <input type="radio" name="voice" value={v} checked={draft.voice === v} onChange={() => set("voice", v)} className="sr-only" />
                  <span className="text-sm font-medium text-graphite-900">{S.voiceNames[v]}</span>
                  <span className="text-xs text-graphite-500">{S.voiceHints[v]}</span>
                </label>
              ))}
            </div>
            {fe.voice && <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{fe.voice}</p>}
          </fieldset>
          <Field label={S.toneNote} name="toneNote" error={fe.toneNote} hint={S.toneNoteHint}>
            {textarea("toneNote", LIMITS.toneNote, 2)}
          </Field>
        </div>
      </Card>

      <Card>
        <div className="flex flex-col gap-4 px-4 py-4">
          <SectionTitle icon="customers">{S.audienceTitle}</SectionTitle>
          <Field label={S.targetAudience} name="targetAudience" error={fe.targetAudience} hint={S.targetAudienceHint}>
            {textarea("targetAudience", LIMITS.targetAudience)}
          </Field>
          <Field label={S.marketingObjectives} name="marketingObjectives" error={fe.marketingObjectives} hint={S.marketingObjectivesHint}>
            {textarea("marketingObjectives", LIMITS.marketingObjectives)}
          </Field>
          <Field label={S.language} name="contentLanguage" error={fe.contentLanguage}>
            <Select name="contentLanguage" value={draft.contentLanguage} disabled={ro} invalid={!!fe.contentLanguage} onChange={(e) => set("contentLanguage", e.target.value)}>
              {CONTENT_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      <Card>
        <div className="flex flex-col gap-4 px-4 py-4">
          <SectionTitle icon="info">{S.claimsTitle}</SectionTitle>
          <ChipInput label={S.approvedClaims} hint={S.approvedHint} name="approvedClaims" values={draft.approvedClaims} onChange={(v) => set("approvedClaims", v)} max={LIMITS.claims} maxLength={LIMITS.claimMax} error={fe.approvedClaims} disabled={ro} />
          <ChipInput label={S.prohibitedClaims} hint={S.prohibitedHint} name="prohibitedClaims" values={draft.prohibitedClaims} onChange={(v) => set("prohibitedClaims", v)} max={LIMITS.claims} maxLength={LIMITS.claimMax} error={fe.prohibitedClaims} disabled={ro} />
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" name="regulatedCategory" checked={draft.regulatedCategory} disabled={ro} onChange={(e) => set("regulatedCategory", e.target.checked)} className="mt-0.5 h-5 w-5 accent-accent-600" />
            <span>
              <span className="font-medium text-graphite-900">{S.regulated}</span>
              <span className="block text-xs text-graphite-500">{S.regulatedHint}</span>
            </span>
          </label>
        </div>
      </Card>

      <Disclosure summary={S.advancedTitle}>
        <div className="flex flex-col gap-4">
          <ColourList values={draft.brandColours} onChange={(v) => set("brandColours", v)} max={LIMITS.colours} error={fe.brandColours} disabled={ro} />
          <Field label={S.visualStyle} name="visualStyle" error={fe.visualStyle} hint={S.visualStyleHint}>
            {textarea("visualStyle", LIMITS.visualStyle, 2)}
          </Field>
          <Field label={S.promotionalPreferences} name="promotionalPreferences" error={fe.promotionalPreferences} hint={S.promotionalPreferencesHint}>
            {textarea("promotionalPreferences", LIMITS.promotionalPreferences, 2)}
          </Field>
          <Field label={S.logoNote} name="logoNote" error={fe.logoNote} hint={S.logoNoteHint}>
            {textarea("logoNote", LIMITS.logoNote, 2)}
          </Field>
        </div>
      </Disclosure>

      {state.message && !state.ok && (
        <Alert tone="danger" title={S.statusErrorTitle}>
          {state.message}
        </Alert>
      )}
      {state.message && state.ok && !dirty && <Alert tone="success">{state.message}</Alert>}

      {ro ? (
        <Alert tone="info">{S.readOnly}</Alert>
      ) : (
        <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 border-t border-graphite-200 bg-white/95 px-1 py-3">
          <SubmitButton pendingLabel={S.saving}>{S.save}</SubmitButton>
          <span data-testid="save-status" role="status" className={`flex items-center gap-1.5 text-sm ${dirty ? "text-warning-700" : "text-graphite-700"}`}>
            <StatusGlyph icon={dirty ? "alert" : wasSaved ? "check" : "circle"} size="sm" />
            {status}
          </span>
        </div>
      )}
    </form>
  );
}
