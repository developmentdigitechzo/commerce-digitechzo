"use client";

import { useActionState } from "react";
import { saveThemeAction } from "@/server/actions/storefront";
import { Alert, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { SECTION_LABELS, THEME_PRESETS, THEME_PRESET_KEYS, type SectionConfig, type ThemePresetKey } from "@/lib/storefront-themes";

export function ThemeForm({
  storeId,
  preset,
  tagline,
  announcement,
  sections,
}: {
  storeId: string;
  preset: ThemePresetKey;
  tagline: string;
  announcement: string;
  sections: SectionConfig[];
}) {
  const [state, action] = useActionState(saveThemeAction, { ok: false });
  const fe = state.fieldErrors ?? {};
  const v = state.values;
  const currentPreset = (v?.preset as ThemePresetKey | undefined) ?? preset;
  return (
    <form action={action} className="flex flex-col gap-6" noValidate>
      <input type="hidden" name="storeId" value={storeId} />

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-graphite-900">Theme</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {THEME_PRESET_KEYS.map((key) => {
            const p = THEME_PRESETS[key];
            const t = p.tokens;
            return (
              <label key={key} className="relative flex cursor-pointer flex-col gap-2 rounded-md border border-graphite-300 bg-white p-3 has-[:checked]:border-accent-600 has-[:checked]:ring-2 has-[:checked]:ring-accent-600 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-600">
                <input type="radio" name="preset" value={key} defaultChecked={key === currentPreset} className="sr-only" />
                <span className="flex h-12 overflow-hidden rounded border border-graphite-200" aria-hidden="true">
                  {[t.bg, t.surface, t.primary, t.accent, t.announcementBg].map((c, i) => (
                    <span key={i} className="flex-1" style={{ background: c }} />
                  ))}
                </span>
                <span className="text-sm font-medium text-graphite-900" style={{ fontFamily: t.displayFont }}>{p.label}</span>
                <span className="text-xs text-graphite-500">{p.blurb}</span>
              </label>
            );
          })}
        </div>
        {fe.preset && <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{fe.preset}</p>}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tagline" name="tagline" error={fe.tagline} hint="Shown large on your home page. Leave empty to show your store name.">
          <Input name="tagline" defaultValue={v?.tagline ?? tagline} maxLength={120} invalid={!!fe.tagline} />
        </Field>
        <Field label="Announcement bar" name="announcement" error={fe.announcement} hint="One short line above the header. Leave empty to hide it.">
          <Input name="announcement" defaultValue={v?.announcement ?? announcement} maxLength={160} invalid={!!fe.announcement} />
        </Field>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-graphite-900">Home page sections</legend>
        <ul className="divide-y divide-graphite-200 rounded-md border border-graphite-200 bg-white">
          {sections.map((s, i) => (
            <li key={s.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
              <label className="flex min-h-11 flex-1 items-center gap-3 text-sm md:min-h-9">
                <input type="checkbox" name={`show_${s.key}`} defaultChecked={v ? v[`show_${s.key}`] === "on" : s.visible} className="h-5 w-5 accent-accent-600" />
                <span>
                  <span className="font-medium text-graphite-900">{SECTION_LABELS[s.key].label}</span>
                  <span className="block text-xs text-graphite-500">{SECTION_LABELS[s.key].hint}</span>
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-graphite-500">
                Position
                <select name={`order_${s.key}`} defaultValue={v?.[`order_${s.key}`] || String(i + 1)} className="min-h-11 rounded-md border border-graphite-400 bg-white px-2 text-base md:text-sm text-graphite-900 md:min-h-9">
                  {sections.map((_, n) => (
                    <option key={n} value={n + 1}>{n + 1}</option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
        {fe.sections && <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{fe.sections}</p>}
      </fieldset>

      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div>
        <SubmitButton pendingLabel="Saving…">Save storefront</SubmitButton>
      </div>
    </form>
  );
}
