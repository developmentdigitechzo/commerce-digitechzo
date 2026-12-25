"use client";

import { useEffect, useState } from "react";
import { saveBrandAction, type BrandFormState } from "@/server/actions/brand";
import { Alert, Disclosure, Field, Input, Select, StickyActions, inputClass } from "@/components/ui";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";
import { StatusGlyph } from "@/components/icons";
import { BRAND_VOICES, CONTENT_LANGUAGES, LIMITS, type BrandProfileContent } from "@/lib/brand-profile";
import { Panel, PickTick, pickClass } from "@/components/studio/panel";
import { VoiceFace } from "@/components/studio/scenes";
import { BrandPreview } from "./brand-preview";
import { ChipInput } from "./chip-input";
import { ColourList } from "./colour-list";
import { S } from "./strings";

const VOICE_HUES: Record<string, string> = { friendly: "hue-coral", professional: "hue-sky", luxury: "hue-violet", playful: "hue-pink", simple: "hue-green" };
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
  const [state, form] = useKeptForm<BrandFormState>(saveBrandAction);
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
    <form {...form} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]" noValidate>
      <div className="min-w-0 lg:sticky lg:top-20 lg:order-last">
        <BrandPreview draft={draft} />
      </div>
      <div className="flex min-w-0 flex-col gap-6">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="expectedVersion" value={baseVersion} />

      <Panel hue="pink" scene="shop" title={S.basics}>
        <div className="flex flex-col gap-5">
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
      </Panel>

      <Panel hue="marigold" scene="customers" title={S.voiceTitle}>
        <div className="flex flex-col gap-6">
          <fieldset disabled={ro}>
            <legend className="sr-only">{S.voiceTitle}</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {BRAND_VOICES.map((v) => (
                <label
                  key={v}
                  className={`${VOICE_HUES[v]} ${pickClass} flex flex-col p-4`}
                >
                  <input type="radio" name="voice" value={v} checked={draft.voice === v} onChange={() => set("voice", v)} className="sr-only" />
                  <PickTick />
                  <VoiceFace voice={v} className="mb-3 h-16 w-16 transition-transform duration-300 ease-spring group-hover/pick:-rotate-6 group-has-[:checked]/pick:scale-110" />
                  <span className="text-lg font-bold leading-6 tracking-[-0.02em] text-navy-900">{S.voiceNames[v]}</span>
                  <span className="mt-0.5 text-[0.8125rem] leading-[1.125rem] text-graphite-700">{S.voiceHints[v]}</span>
                </label>
              ))}
            </div>
            {fe.voice && <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{fe.voice}</p>}
          </fieldset>
          <Field label={S.toneNote} name="toneNote" error={fe.toneNote} hint={S.toneNoteHint}>
            {textarea("toneNote", LIMITS.toneNote, 2)}
          </Field>
        </div>
      </Panel>

      <Panel hue="sky" scene="money" title={S.audienceTitle}>
        <div className="flex flex-col gap-5">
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
      </Panel>

      <Panel hue="green" scene="count" title={S.claimsTitle}>
        <div className="flex flex-col gap-6">
          <ChipInput label={S.approvedClaims} hint={S.approvedHint} name="approvedClaims" values={draft.approvedClaims} onChange={(v) => set("approvedClaims", v)} max={LIMITS.claims} maxLength={LIMITS.claimMax} error={fe.approvedClaims} disabled={ro} />
          <ChipInput label={S.prohibitedClaims} hint={S.prohibitedHint} name="prohibitedClaims" values={draft.prohibitedClaims} onChange={(v) => set("prohibitedClaims", v)} max={LIMITS.claims} maxLength={LIMITS.claimMax} error={fe.prohibitedClaims} disabled={ro} />
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" name="regulatedCategory" checked={draft.regulatedCategory} disabled={ro} onChange={(e) => set("regulatedCategory", e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0 accent-navy-900" />
            <span>
              <span className="font-medium text-graphite-900">{S.regulated}</span>
              <span className="block text-xs text-graphite-500">{S.regulatedHint}</span>
            </span>
          </label>
        </div>
      </Panel>

      <Disclosure summary={S.advancedTitle} className="!rounded-[var(--radius-card)] shadow-e1">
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
        <StickyActions className="max-md:!-mx-4 max-md:!px-4 md:!sticky md:!bottom-4 md:z-20 md:items-center md:rounded-[var(--radius-card)] md:!bg-white/95 md:!px-4 md:!py-3 md:shadow-e3">
          <span data-testid="save-status" role="status" className={`flex items-center gap-1.5 text-sm ${dirty ? "text-warning-700" : "text-graphite-700"}`}>
            <StatusGlyph icon={dirty ? "alert" : wasSaved ? "check" : "circle"} size="sm" />
            {status}
          </span>
          <SubmitButton pendingLabel={S.saving}>{S.save}</SubmitButton>
        </StickyActions>
      )}
      </div>
    </form>
  );
}
