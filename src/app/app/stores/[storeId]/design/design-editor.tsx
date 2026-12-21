"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { publishAction, rollbackAction, saveDraftAction } from "@/server/actions/design";
import { Alert, Card, cx, inputClass, SectionTitle } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Icon } from "@/components/icons";
import { SECTION_LIBRARY, UNAVAILABLE_SECTIONS } from "@/lib/design/sections";
import { checkLink } from "@/lib/design/link";
import { canonicalJson } from "@/lib/design/canonical";
import type { DesignPack, HomeConfig, HomeSectionConfig, SectionContent } from "@/lib/design/types";
import { PreviewPanel } from "./preview-panel";
import { S } from "./strings";

export interface Choice {
  slug: string;
  name: string;
}
export interface VersionRow {
  version: number;
  action: string;
  restoredFrom: number | null;
  createdAt: string;
  isLive: boolean;
}
export interface SectionVis {
  key: string;
  show: boolean;
  reason: string | null;
}

interface Props {
  storeId: string;
  pack: DesignPack;
  initial: HomeConfig;
  products: Choice[];
  categories: Choice[];
  pages: { slug: string; title: string }[];
  states: SectionVis[];
  liveVersion: number | null;
  unpublishedChanges: boolean;
  versions: VersionRow[];
  canPublish: boolean;
  storeIsLive: boolean;
}

const norm = (c: HomeConfig) => canonicalJson(c);

export function DesignEditor(p: Props) {
  const [config, setConfig] = useState<HomeConfig>(p.initial);
  // When the saved draft changes on the server (save, restore, new pack) follow it, unless the merchant has unsaved edits.
  const [prevInitial, setPrevInitial] = useState<HomeConfig>(p.initial);
  if (norm(prevInitial) !== norm(p.initial)) {
    const wasClean = norm(config) === norm(prevInitial);
    setPrevInitial(p.initial);
    if (wasClean) setConfig(p.initial);
  }
  const [saveState, saveAction] = useActionState(saveDraftAction, { ok: false });
  const [pubState, pubAction] = useActionState(publishAction, { ok: false });
  const dirty = useMemo(() => norm(config) !== norm(p.initial), [config, p.initial]);
  const errors = saveState.ok ? {} : (saveState.fieldErrors ?? {});

  // Warn before leaving the page with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const patch = (i: number, fn: (s: HomeSectionConfig) => HomeSectionConfig) => setConfig((c) => ({ ...c, sections: c.sections.map((s, j) => (j === i ? fn(s) : s)) }));
  const content = (i: number, c: Partial<SectionContent>) => patch(i, (s) => ({ ...s, content: { ...s.content, ...c } }));
  const move = (i: number, d: -1 | 1) =>
    setConfig((c) => {
      const j = i + d;
      if (j < 0 || j >= c.sections.length) return c;
      const next = [...c.sections];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return { ...c, sections: next };
    });

  const visByKey = new Map(p.states.map((s) => [s.key, s]));
  return (
    <div className="flex flex-col gap-5" data-testid="design-editor">
      <StatusBar dirty={dirty} liveVersion={p.liveVersion} unpublishedChanges={p.unpublishedChanges} />
      {dirty && (
        <Alert tone="warning">
          <span data-testid="unsaved-warning">{S.unsavedWarning}</span>
        </Alert>
      )}
      {!dirty && saveState.ok && saveState.message && (
        <Alert tone="success">
          <span data-testid="save-ok">{saveState.message}</span>
        </Alert>
      )}
      {!saveState.ok && saveState.message && <Alert tone="danger">{saveState.message}</Alert>}

      <form action={saveAction} className="flex flex-col gap-5" noValidate>
        <input type="hidden" name="storeId" value={p.storeId} />
        <input type="hidden" name="config" value={JSON.stringify(config)} />

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="storefront">{S.lookTitle}</SectionTitle>
          </div>
          <div className="grid gap-5 px-4 py-4 lg:grid-cols-2">
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-graphite-900">{S.palette}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {p.pack.palettes.map((pal) => (
                  <label key={pal.id} className="flex min-h-11 cursor-pointer flex-col gap-2 rounded-md border border-graphite-300 bg-white p-2.5 has-[:checked]:border-accent-600 has-[:checked]:ring-2 has-[:checked]:ring-accent-600 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-600">
                    <input type="radio" name="paletteChoice" value={pal.id} checked={config.paletteId === pal.id} onChange={() => setConfig((c) => ({ ...c, paletteId: pal.id }))} className="sr-only" data-testid={`palette-${pal.id}`} />
                    <span className="flex h-8 overflow-hidden rounded border border-graphite-200" aria-hidden="true">
                      {[pal.tokens.bg, pal.tokens.surface, pal.tokens.primary, pal.tokens.accent].map((c, i) => (
                        <span key={i} className="flex-1" style={{ background: c }} />
                      ))}
                    </span>
                    <span className="text-sm font-medium text-graphite-900">{pal.label}</span>
                  </label>
                ))}
              </div>
              {errors.paletteId && <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{errors.paletteId}</p>}
            </fieldset>
            <div>
              <label htmlFor="footerVariant" className="mb-2 block text-sm font-medium text-graphite-900">{S.footer}</label>
              <select id="footerVariant" className={inputClass()} value={config.footerVariant} onChange={(e) => setConfig((c) => ({ ...c, footerVariant: e.target.value as HomeConfig["footerVariant"] }))}>
                {Object.entries(S.footerNames).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="border-t border-graphite-200 px-4 py-3">
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-graphite-900">{S.imageryTitle}</summary>
              <dl className="mt-1 grid gap-2 text-sm text-graphite-700 sm:grid-cols-3">
                <div><dt className="text-xs font-medium text-graphite-500">{S.imageryHero}</dt><dd>{p.pack.imagery.hero}</dd></div>
                <div><dt className="text-xs font-medium text-graphite-500">{S.imageryProduct}</dt><dd>{p.pack.imagery.product}</dd></div>
                <div><dt className="text-xs font-medium text-graphite-500">{S.imageryCategory}</dt><dd>{p.pack.imagery.category}</dd></div>
              </dl>
              <p className="mt-2 text-sm text-graphite-700" data-testid="image-unavailable">{S.imageNotAvailable}</p>
            </details>
          </div>
        </Card>

        <div>
          <h2 className="text-sm font-semibold text-navy-900">{S.sectionsTitle}</h2>
          <p className="mt-1 text-sm text-graphite-700">{S.sectionsIntro}</p>
        </div>

        <ol className="flex flex-col gap-3" data-testid="section-list">
          {config.sections.map((s, i) => {
            const def = SECTION_LIBRARY[s.key];
            const rule = p.pack.sections.find((r) => r.type === s.key);
            const vis = visByKey.get(s.key);
            const f = def.fields;
            const err = (field: string) => errors[`sections.${i}.${field}`];
            const willShow = s.visible && (vis ? vis.show : true);
            return (
              <li key={s.key} className="rounded-[var(--radius-card)] border border-graphite-200 bg-white" data-testid={`section-${s.key}`} data-visible={s.visible ? "true" : "false"}>
                <div className="flex flex-wrap items-center gap-2 border-b border-graphite-200 px-3 py-2 sm:px-4">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-navy-900">{def.label}</h3>
                    <p className="text-xs text-graphite-500">{def.description}</p>
                  </div>
                  <span className={cx("inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium", willShow ? "border-success-700/20 bg-success-50 text-success-700" : "border-graphite-200 bg-graphite-100 text-graphite-700")} data-testid={`state-${s.key}`}>
                    {willShow ? S.showing : S.willNotShow}
                  </span>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={S.moveUp(def.label)} data-testid={`up-${s.key}`} className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-graphite-300 bg-white text-graphite-700 hover:bg-graphite-50 disabled:opacity-40">
                      <Icon name="expand" size="sm" className="rotate-180" />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === config.sections.length - 1} aria-label={S.moveDown(def.label)} data-testid={`down-${s.key}`} className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-graphite-300 bg-white text-graphite-700 hover:bg-graphite-50 disabled:opacity-40">
                      <Icon name="expand" size="sm" />
                    </button>
                  </div>
                </div>
                {!willShow && s.visible && vis?.reason && <p className="border-b border-graphite-200 bg-graphite-50 px-4 py-2 text-xs text-graphite-700" data-testid={`reason-${s.key}`}>{vis.reason}</p>}
                {s.visible && willShow && vis?.reason && <p className="border-b border-graphite-200 bg-graphite-50 px-4 py-2 text-xs text-graphite-700">{vis.reason}</p>}
                <div className="flex flex-col gap-4 px-3 py-4 sm:px-4">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-graphite-900">
                    <input type="checkbox" checked={s.visible} onChange={(e) => patch(i, (x) => ({ ...x, visible: e.target.checked }))} className="h-5 w-5 accent-[var(--color-accent-600)]" data-testid={`toggle-${s.key}`} />
                    {S.show}
                  </label>

                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-graphite-900">{S.layout}</legend>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {def.variants.filter((v) => rule?.allowedVariants.includes(v.id)).map((v) => (
                        <label key={v.id} className="flex min-h-11 cursor-pointer gap-2 rounded-md border border-graphite-300 bg-white p-2.5 has-[:checked]:border-accent-600 has-[:checked]:ring-2 has-[:checked]:ring-accent-600 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-600">
                          <input type="radio" name={`variant-${s.key}`} value={v.id} checked={s.variant === v.id} onChange={() => patch(i, (x) => ({ ...x, variant: v.id }))} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent-600)]" data-testid={`variant-${s.key}-${v.id}`} />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-graphite-900">{v.label}</span>
                            <span className="block text-xs text-graphite-500">{v.description}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    {err("variant") && <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{err("variant")}</p>}
                  </fieldset>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {f.headline && (
                      <TextField id={`headline-${s.key}`} label={S.headline} value={s.content.headline ?? ""} max={80} error={err("headline")} onChange={(v) => content(i, { headline: v })} />
                    )}
                    {f.cta && (
                      <TextField id={`ctaLabel-${s.key}`} label={S.buttonLabel} value={s.content.ctaLabel ?? ""} max={30} error={err("ctaLabel")} onChange={(v) => content(i, { ctaLabel: v })} />
                    )}
                    {f.body && (
                      <div className="sm:col-span-2">
                        <label htmlFor={`body-${s.key}`} className="mb-1.5 block text-sm font-medium text-graphite-900">{S.supporting}</label>
                        <textarea id={`body-${s.key}`} rows={3} maxLength={400} value={s.content.body ?? ""} onChange={(e) => content(i, { body: e.target.value })} aria-invalid={err("body") ? true : undefined} className={cx(inputClass(!!err("body")), "py-2")} />
                        {err("body") && <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{err("body")}</p>}
                      </div>
                    )}
                    {f.cta && (
                      <div className="sm:col-span-2">
                        <DestinationField id={`dest-${s.key}`} value={s.content.ctaHref ?? ""} error={err("ctaHref")} categories={p.categories} products={p.products} pages={p.pages} onChange={(v) => content(i, { ctaHref: v })} />
                      </div>
                    )}
                  </div>

                  {f.products > 0 && (
                    <Picker
                      legend={s.key === "hero" ? S.pickHeroProduct : S.pickProducts}
                      hint={s.key === "hero" ? S.pickHeroProductHint : S.pickProductsHint(f.products)}
                      options={p.products}
                      empty={S.noProducts}
                      selected={s.content.productSlugs ?? []}
                      max={f.products}
                      single={s.key === "hero"}
                      error={err("productSlugs")}
                      testId={`products-${s.key}`}
                      onChange={(v) => content(i, { productSlugs: v })}
                    />
                  )}
                  {f.categories > 0 && (
                    <Picker
                      legend={f.categories === 1 ? S.pickCategory : S.pickCategories}
                      hint={f.categories === 1 ? undefined : S.pickCategoriesHint}
                      options={p.categories}
                      empty={S.noCategories}
                      selected={s.content.categorySlugs ?? []}
                      max={f.categories}
                      single={f.categories === 1}
                      error={err("categorySlugs")}
                      testId={`categories-${s.key}`}
                      onChange={(v) => content(i, { categorySlugs: v })}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle>{S.unavailableTitle}</SectionTitle>
          </div>
          <div className="px-4 py-3">
            <p className="text-sm text-graphite-700">{S.unavailableNote}</p>
            <ul className="mt-2 flex flex-col gap-1 text-sm text-graphite-900" data-testid="unavailable-sections">
              {UNAVAILABLE_SECTIONS.map((u) => (
                <li key={u.id}><span className="font-medium">{u.label}.</span> <span className="text-graphite-700">{u.reason}</span></li>
              ))}
            </ul>
          </div>
        </Card>

        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-graphite-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-md sm:border">
          <SubmitButton pendingLabel={S.saving} disabled={!dirty}>{S.save}</SubmitButton>
          <span className="text-sm text-graphite-700" aria-live="polite" data-testid="dirty-state">{dirty ? S.statusDraftUnsaved : S.statusDraftSaved}</span>
        </div>
      </form>

      <PreviewPanel storeId={p.storeId} dirty={dirty} savedKey={p.initial} categories={p.categories} products={p.products} />

      <Card>
        <div className="border-b border-graphite-200 px-4 py-3">
          <SectionTitle>{S.publishTitle}</SectionTitle>
        </div>
        <div className="flex flex-col gap-3 px-4 py-4">
          <p className="text-sm text-graphite-700">{S.publishBody}</p>
          {!p.storeIsLive && <Alert tone="info">{S.storeNotPublished}</Alert>}
          {dirty && <p className="text-sm text-warning-700" data-testid="publish-needs-save">{S.publishNeedsSave}</p>}
          {!dirty && p.liveVersion !== null && !p.unpublishedChanges && <p className="text-sm text-graphite-700">{S.publishNothing}</p>}
          {!p.canPublish && <p className="text-sm text-graphite-700">{S.publishNoPermission}</p>}
          {pubState.message && <Alert tone={pubState.ok ? "success" : "danger"}><span data-testid="publish-message">{pubState.message}</span></Alert>}
          <form action={pubAction}>
            <input type="hidden" name="storeId" value={p.storeId} />
            <SubmitButton pendingLabel={S.publishing} disabled={dirty || !p.canPublish || (p.liveVersion !== null && !p.unpublishedChanges)}>
              <span data-testid="publish-button">{S.publish}</span>
            </SubmitButton>
          </form>
        </div>
      </Card>

      <VersionHistory storeId={p.storeId} versions={p.versions} canPublish={p.canPublish} />
    </div>
  );
}

function StatusBar({ dirty, liveVersion, unpublishedChanges }: { dirty: boolean; liveVersion: number | null; unpublishedChanges: boolean }) {
  const chip = "inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs font-medium";
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Status" data-testid="design-status">
      <li className={cx(chip, dirty ? "border-warning-700/30 bg-warning-50 text-warning-700" : "border-success-700/20 bg-success-50 text-success-700")} data-testid="status-draft">
        {dirty ? S.statusDraftUnsaved : S.statusDraftSaved}
      </li>
      <li className={cx(chip, liveVersion !== null ? "border-success-700/20 bg-success-50 text-success-700" : "border-graphite-200 bg-graphite-100 text-graphite-700")} data-testid="status-live">
        {liveVersion !== null ? S.statusLive(liveVersion) : S.statusNotLive}
      </li>
      {liveVersion !== null && (
        <li className={cx(chip, "border-graphite-200 bg-graphite-100 text-graphite-700")} data-testid="status-diff">
          {unpublishedChanges ? S.statusChanges : S.statusSame}
        </li>
      )}
    </ul>
  );
}

function TextField({ id, label, value, max, error, onChange }: { id: string; label: string; value: string; max: number; error?: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-graphite-900">{label}</label>
      <input id={id} type="text" value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} className={inputClass(!!error)} />
      {error && <p id={`${id}-error`} className="mt-1 text-xs font-medium text-danger-700" role="alert">{error}</p>}
    </div>
  );
}

/** Button destination: a list of real places in the store, or an https address. A dead internal link cannot be chosen. */
function DestinationField({ id, value, error, categories, products, pages, onChange }: { id: string; value: string; error?: string; categories: Choice[]; products: Choice[]; pages: { slug: string; title: string }[]; onChange: (v: string) => void }) {
  const options: { value: string; label: string }[] = [
    { value: "/", label: S.dest.home },
    { value: "/shop", label: S.dest.shop },
    ...categories.map((c) => ({ value: `/shop?category=${c.slug}`, label: S.dest.category(c.name) })),
    ...pages.map((x) => ({ value: `/pages/${x.slug}`, label: S.dest.page(x.title) })),
    ...products.map((x) => ({ value: `/products/${x.slug}`, label: S.dest.product(x.name) })),
    { value: "/cart", label: S.dest.cart },
  ];
  const known = options.some((o) => o.value === value);
  const isHttps = /^https:\/\//i.test(value);
  const [custom, setCustom] = useState(isHttps || (value !== "" && !known));
  const selectValue = custom ? "__custom" : value === "" ? "" : known ? value : "__missing";
  const check = custom && value ? checkLink(value) : null;
  const shownError = error ?? (check && !check.ok ? check.message : undefined);
  return (
    <div className="flex flex-col gap-2">
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-graphite-900">{S.buttonGo}</label>
        <select
          id={id}
          className={inputClass(!!shownError)}
          value={selectValue}
          aria-invalid={shownError ? true : undefined}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "__custom") {
              setCustom(true);
              onChange(isHttps ? value : "https://");
            } else {
              setCustom(false);
              onChange(v);
            }
          }}
        >
          <option value="">{S.buttonNone}</option>
          {selectValue === "__missing" && <option value="__missing" disabled>{S.dest.missing}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
          <option value="__custom">{S.buttonCustom}</option>
        </select>
      </div>
      {custom && (
        <div>
          <label htmlFor={`${id}-url`} className="mb-1.5 block text-sm font-medium text-graphite-900">{S.buttonCustomLabel}</label>
          <input id={`${id}-url`} type="url" inputMode="url" value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://" aria-describedby={`${id}-url-hint`} aria-invalid={shownError ? true : undefined} className={inputClass(!!shownError)} />
          <p id={`${id}-url-hint`} className="mt-1 text-xs text-graphite-500">{S.buttonCustomHint}</p>
        </div>
      )}
      {shownError && <p className="text-xs font-medium text-danger-700" role="alert" data-testid={`${id}-error`}>{shownError}</p>}
    </div>
  );
}

function Picker({ legend, hint, options, empty, selected, max, single, error, testId, onChange }: { legend: string; hint?: string; options: Choice[]; empty: string; selected: string[]; max: number; single: boolean; error?: string; testId: string; onChange: (v: string[]) => void }) {
  if (options.length === 0) return <p className="text-sm text-graphite-700">{legend}: {empty}</p>;
  const toggle = (slug: string) => {
    if (single) return onChange(selected[0] === slug ? [] : [slug]);
    if (selected.includes(slug)) return onChange(selected.filter((x) => x !== slug));
    if (selected.length >= max) return;
    onChange([...selected, slug]);
  };
  return (
    <fieldset data-testid={testId}>
      <legend className="mb-1 text-sm font-medium text-graphite-900">{legend}</legend>
      {hint && <p className="mb-2 text-xs text-graphite-500">{hint}</p>}
      <ul className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-graphite-200 p-1 sm:grid-cols-2">
        {options.map((o) => {
          const on = selected.includes(o.slug);
          return (
            <li key={o.slug}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 text-sm text-graphite-900 hover:bg-graphite-50">
                <input type={single ? "radio" : "checkbox"} name={`${testId}-pick`} checked={on} onChange={() => toggle(o.slug)} onClick={single && on ? () => toggle(o.slug) : undefined} disabled={!on && !single && selected.length >= max} className="h-5 w-5 shrink-0 accent-[var(--color-accent-600)]" />
                <span className="min-w-0 break-words">{o.name}</span>
              </label>
            </li>
          );
        })}
      </ul>
      {error && <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{error}</p>}
    </fieldset>
  );
}

function VersionHistory({ storeId, versions, canPublish }: { storeId: string; versions: VersionRow[]; canPublish: boolean }) {
  const [state, action] = useActionState(rollbackAction, { ok: false });
  return (
    <Card>
      <div className="border-b border-graphite-200 px-4 py-3">
        <SectionTitle>{S.historyTitle}</SectionTitle>
      </div>
      <div className="flex flex-col gap-3 px-4 py-4">
        {state.message && <Alert tone={state.ok ? "success" : "danger"}><span data-testid="rollback-message">{state.message}</span></Alert>}
        {versions.length === 0 ? (
          <p className="text-sm text-graphite-700" data-testid="history-empty">{S.historyEmpty}</p>
        ) : (
          <>
            <p className="text-xs text-graphite-500">{S.historyRestoreNote}</p>
            <ul className="divide-y divide-graphite-200 rounded-md border border-graphite-200" data-testid="version-list">
              {versions.map((v) => (
                <li key={v.version} className="flex flex-wrap items-center gap-3 px-3 py-2" data-testid={`version-${v.version}`}>
                  <span className="text-sm font-medium text-graphite-900">Version {v.version}</span>
                  <span className="text-xs text-graphite-500">{v.action === "rollback" ? S.historyRollback(v.restoredFrom) : S.historyPublish} · {new Date(v.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
                  {v.isLive && <span className="rounded-md border border-success-700/20 bg-success-50 px-2 py-0.5 text-xs font-medium text-success-700">{S.historyLive}</span>}
                  {canPublish && !v.isLive && (
                    <form action={action} className="ml-auto">
                      <input type="hidden" name="storeId" value={storeId} />
                      <input type="hidden" name="version" value={v.version} />
                      <SubmitButton variant="secondary" size="sm" pendingLabel={S.historyRestoring}>
                        <span data-testid={`restore-${v.version}`}>{S.historyRestore(v.version)}</span>
                      </SubmitButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Card>
  );
}
