"use client";

import Link from "@/components/link";
import { saveThemeAction } from "@/server/actions/storefront";
import { Alert, Field, Input, StickyActions } from "@/components/ui";
import { MiniStore } from "@/components/studio/mini-store";
import { Panel, PickTick, pickClass } from "@/components/studio/panel";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";
import { SECTION_LABELS, THEME_PRESETS, THEME_PRESET_KEYS, type SectionConfig, type ThemePresetKey } from "@/lib/storefront-themes";

export function ThemeForm({
  storeId,
  storeName,
  preset,
  tagline,
  announcement,
  sections,
  designLive = false,
}: {
  storeId: string;
  storeName: string;
  preset: ThemePresetKey;
  tagline: string;
  announcement: string;
  sections: SectionConfig[];
  /** A published homepage design decides colours, tagline and sections; this form keeps the announcement bar. */
  designLive?: boolean;
}) {
  const [state, form] = useKeptForm(saveThemeAction);
  const fe = state.fieldErrors ?? {};
  const v = state.values;
  const currentPreset = (v?.preset as ThemePresetKey | undefined) ?? preset;
  return (
    <form {...form} className="flex flex-col gap-6" noValidate>
      <input type="hidden" name="storeId" value={storeId} />
      {designLive && (
        <div data-testid="design-overrides">
          <Alert tone="info" title="Your published homepage design is in charge">
            Colours, the home page headline and the home page sections come from <Link href={`/app/stores/${storeId}/design`} className="font-semibold underline">Homepage design</Link>. The theme, tagline and sections below are kept but shoppers do not see them. The announcement bar works as usual.
          </Alert>
        </div>
      )}

      <Panel hue="pink" scene="settings" legend title="Theme" note={designLive ? "Not in use while a homepage design is published." : "Try one on. Shoppers see the change after you save."}>
        <div className="grid gap-4 sm:grid-cols-3">
          {THEME_PRESET_KEYS.map((key) => {
            const p = THEME_PRESETS[key];
            const t = p.tokens;
            return (
              <label key={key} className={`${pickClass} flex gap-4 p-3 sm:flex-col`}>
                <input type="radio" name="preset" value={key} defaultChecked={key === currentPreset} className="sr-only" />
                <PickTick />
                <MiniStore t={t} name={storeName} font={t.displayFont} size="0.46rem" className="w-[46%] shrink-0 self-start rounded-xl shadow-e2 ring-1 ring-navy-900/10 sm:w-full" />
                <span className="min-w-0 self-center sm:self-auto">
                  <span className="block text-lg font-bold leading-6 text-navy-900" style={{ fontFamily: t.displayFont }}>{p.label}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-5 text-graphite-700">{p.blurb}</span>
                </span>
              </label>
            );
          })}
        </div>
        {fe.preset && <p className="mt-2 text-xs font-medium text-danger-700" role="alert">{fe.preset}</p>}
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Field label="Tagline" name="tagline" error={fe.tagline} hint="Shown large on your home page. Leave empty to show your store name.">
            <Input name="tagline" defaultValue={v?.tagline ?? tagline} maxLength={120} invalid={!!fe.tagline} />
          </Field>
          <Field label="Announcement bar" name="announcement" error={fe.announcement} hint="One short line above the header. Leave empty to hide it.">
            <Input name="announcement" defaultValue={v?.announcement ?? announcement} maxLength={160} invalid={!!fe.announcement} />
          </Field>
        </div>
      </Panel>

      <Panel hue="marigold" scene="count" legend title="Home page sections" note="Tick what shoppers see and set the order.">
        <ul className="grid gap-3 lg:grid-cols-2">
          {sections.map((s, i) => (
            <li key={s.key} className="group/row flex items-center gap-3 rounded-[var(--radius-card)] bg-graphite-50 p-3 ring-1 ring-inset ring-graphite-200 transition-colors duration-200 has-[input:checked]:bg-hue-soft has-[input:checked]:ring-transparent">
              <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
                <input type="checkbox" name={`show_${s.key}`} defaultChecked={v ? v[`show_${s.key}`] === "on" : s.visible} className="h-6 w-6 shrink-0 accent-navy-900" />
                <span className="min-w-0">
                  <span className="block text-base font-bold leading-5 text-navy-900">{SECTION_LABELS[s.key].label}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-[1.125rem] text-graphite-700">{SECTION_LABELS[s.key].hint}</span>
                </span>
              </label>
              <label className="flex shrink-0 flex-col items-center gap-0.5 text-[0.6875rem] font-semibold text-graphite-700">
                Position
                <select name={`order_${s.key}`} defaultValue={v?.[`order_${s.key}`] || String(i + 1)} className="min-h-11 rounded-xl border border-graphite-400 bg-white px-2 text-lg font-bold text-navy-900">
                  {sections.map((_, n) => (
                    <option key={n} value={n + 1}>{n + 1}</option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
        {fe.sections && <p className="mt-2 text-xs font-medium text-danger-700" role="alert">{fe.sections}</p>}
      </Panel>

      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <StickyActions className="max-md:!-mx-4 max-md:!px-4">
        <SubmitButton pendingLabel="Saving…">Save storefront</SubmitButton>
      </StickyActions>
    </form>
  );
}
