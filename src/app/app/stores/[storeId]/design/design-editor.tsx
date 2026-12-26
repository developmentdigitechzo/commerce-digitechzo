"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useKeptForm } from "@/components/use-kept-form";
import { publishAction, rollbackAction, saveDraftAction } from "@/server/actions/design";
import { MiniStore, SectionWire } from "@/components/studio/mini-store";
import { Panel, PickTick, pickClass } from "@/components/studio/panel";
import { Alert, cx, inputClass } from "@/components/ui";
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
  /** Ready to show, in the store's time zone (the browser's own zone would differ from the server's page). */
  when: string;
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

const SECTION_HUES: Record<string, string> = {
  hero: "hue-coral",
  category_nav: "hue-marigold",
  featured_products: "hue-pink",
  collection_grid: "hue-violet",
  new_arrivals: "hue-sky",
  best_sellers: "hue-green",
  promo_banner: "hue-coral",
  brand_story: "hue-violet",
  trust: "hue-green",
};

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
  // useKeptForm: a plain form action resets the boxes to their first choices after every save.
  const [saveState, saveForm] = useKeptForm(saveDraftAction);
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
  const tokens = (p.pack.palettes.find((x) => x.id === config.paletteId) ?? p.pack.palettes[0]!).tokens;
  const shown = config.sections.filter((s) => s.visible && (visByKey.get(s.key)?.show ?? true)).map((s) => ({ key: s.key, variant: s.variant }));
  return (
    <div className="flex flex-col gap-6" data-testid="design-editor">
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

      <form {...saveForm} className="flex flex-col gap-5" noValidate>
        <input type="hidden" name="storeId" value={p.storeId} />
        <input type="hidden" name="config" value={JSON.stringify(config)} />

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <aside aria-label={S.sketchTitle} className="hue-violet min-w-0 rounded-[var(--radius-panel)] bg-hue-soft p-4 lg:sticky lg:top-20 lg:order-last">
          <div className="flex items-center gap-4 lg:flex-col lg:items-stretch">
            <div className="min-w-0 flex-1 lg:order-last">
              <h2 className="text-lg font-bold leading-6 tracking-[-0.02em] text-navy-900">{S.sketchTitle}</h2>
              <p className="mt-1 text-[0.8125rem] leading-[1.125rem] text-graphite-700">{S.sketchNote}</p>
            </div>
            {/* phone */}
            <div aria-hidden="true" className="w-36 shrink-0 rounded-[1.6rem] bg-navy-900 p-1.5 shadow-e4 lg:mx-auto lg:w-56 lg:rounded-[2.1rem] lg:p-2">
              <div className="h-52 overflow-y-auto rounded-[1.3rem] [scrollbar-width:none] lg:h-[26rem] lg:rounded-[1.65rem]" style={{ background: tokens.bg }}>
                {shown.length > 0 ? (
                  <MiniStore t={tokens} name={p.pack.name} font={p.pack.typography.display} sections={shown} size="clamp(0.42rem, 0.2rem + 0.4vw, 0.58rem)" />
                ) : (
                  <p className="p-4 text-xs" style={{ color: tokens.text }}>{S.sketchEmpty}</p>
                )}
              </div>
            </div>
          </div>
        </aside>
        <div className="flex min-w-0 flex-col gap-6">
        <Panel hue="pink" scene="settings" title={S.lookTitle}>
          <div className="grid gap-5">
            <fieldset className="min-w-0">
              <legend className="mb-3 text-sm font-semibold text-navy-900">{S.palette}</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {p.pack.palettes.map((pal) => (
                  <label key={pal.id} className={cx(pickClass, "flex min-h-11 flex-col gap-2.5 p-2.5")}>
                    <input type="radio" name="paletteChoice" value={pal.id} checked={config.paletteId === pal.id} onChange={() => setConfig((c) => ({ ...c, paletteId: pal.id }))} className="absolute inset-0 z-[1] h-full w-full cursor-pointer opacity-0" data-testid={`palette-${pal.id}`} />
                    <PickTick />
                    <MiniStore t={pal.tokens} sections={[{ key: "hero", variant: "split" }]} size="0.46rem" className="rounded-xl ring-1 ring-navy-900/10" />
                    <span className="px-1 pb-0.5 text-sm font-bold text-navy-900">{pal.label}</span>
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
          <div className="mt-5 border-t border-graphite-200 pt-2">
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
        </Panel>

        <div>
          <h2 className="text-headline text-navy-900">{S.sectionsTitle}</h2>
          <p className="mt-1.5 text-sm leading-6 text-graphite-700">{S.sectionsIntro}</p>
        </div>

        <ol className="flex flex-col gap-4" data-testid="section-list">
          {config.sections.map((s, i) => {
            const def = SECTION_LIBRARY[s.key];
            const rule = p.pack.sections.find((r) => r.type === s.key);
            const vis = visByKey.get(s.key);
            const f = def.fields;
            const err = (field: string) => errors[`sections.${i}.${field}`];
            const willShow = s.visible && (vis ? vis.show : true);
            return (
              <li key={s.key} className={cx(SECTION_HUES[s.key], "overflow-hidden rounded-[var(--radius-panel)] shadow-e2 transition-colors duration-300", s.visible ? "bg-white" : "bg-graphite-100")} data-testid={`section-${s.key}`} data-visible={s.visible ? "true" : "false"}>
                <div className={cx("flex flex-wrap items-center gap-x-4 gap-y-3 p-3 sm:p-4", s.visible && "bg-hue-soft")}>
                  <span aria-hidden="true" className={cx("flex h-20 w-24 shrink-0 sm:w-28 items-center overflow-hidden rounded-2xl px-2.5 shadow-e2 transition-opacity duration-300", !s.visible && "opacity-40")} style={{ background: tokens.bg, fontSize: "0.42rem" }}>
                    <span key={s.variant} className="block w-full animate-pop"><SectionWire type={s.key} variant={s.variant} t={tokens} /></span>
                  </span>
                  <div className="min-w-0 flex-1 basis-44">
                    <h3 className="text-lg font-bold leading-6 tracking-[-0.02em] text-navy-900">{def.label}</h3>
                    <p className="text-[0.8125rem] leading-[1.125rem] text-graphite-700">{def.description}</p>
                    <span className={cx("mt-1.5 inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", willShow ? "bg-success-700 text-white" : "bg-white text-graphite-700 ring-1 ring-inset ring-graphite-300")} data-testid={`state-${s.key}`}>
                      {willShow ? S.showing : S.willNotShow}
                    </span>
                  </div>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={S.moveUp(def.label)} data-testid={`up-${s.key}`} className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white text-navy-900 shadow-e1 transition-transform duration-200 ease-spring hover:scale-110 active:scale-90 disabled:opacity-40 disabled:hover:scale-100">
                      <Icon name="expand" size="sm" className="rotate-180" />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === config.sections.length - 1} aria-label={S.moveDown(def.label)} data-testid={`down-${s.key}`} className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white text-navy-900 shadow-e1 transition-transform duration-200 ease-spring hover:scale-110 active:scale-90 disabled:opacity-40 disabled:hover:scale-100">
                      <Icon name="expand" size="sm" />
                    </button>
                  </div>
                </div>
                {!willShow && s.visible && vis?.reason && <p className="px-5 pt-3 text-[0.8125rem] font-medium text-graphite-700" data-testid={`reason-${s.key}`}>{vis.reason}</p>}
                {s.visible && willShow && vis?.reason && <p className="px-5 pt-3 text-[0.8125rem] font-medium text-graphite-700">{vis.reason}</p>}
                <div className="px-4 pt-2 sm:px-5">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-navy-900">
                    <input type="checkbox" checked={s.visible} onChange={(e) => patch(i, (x) => ({ ...x, visible: e.target.checked }))} className="h-6 w-6 accent-navy-900" data-testid={`toggle-${s.key}`} />
                    {S.show}
                  </label>
                </div>
                <details open={s.visible} className="group/edit px-4 pb-3 sm:px-5">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-xl text-sm font-semibold text-hue-ink [&::-webkit-details-marker]:hidden">
                    {S.sectionEdit}
                    <Icon name="expand" size="sm" className="transition-transform duration-300 ease-spring group-open/edit:rotate-180" />
                  </summary>
                  <div className="flex flex-col gap-5 pb-3 pt-2">

                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-graphite-900">{S.layout}</legend>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {def.variants.filter((v) => rule?.allowedVariants.includes(v.id)).map((v) => (
                        <label key={v.id} className={cx(pickClass, "flex min-h-11 flex-col gap-2.5 p-2.5")}>
                          <PickTick />
                          <span aria-hidden="true" className="flex h-24 items-center overflow-hidden rounded-xl px-3 ring-1 ring-navy-900/10" style={{ background: tokens.bg, fontSize: "0.48rem" }}>
                            <span className="block w-full"><SectionWire type={s.key} variant={v.id} t={tokens} /></span>
                          </span>
                          <input type="radio" name={`variant-${s.key}`} value={v.id} checked={s.variant === v.id} onChange={() => patch(i, (x) => ({ ...x, variant: v.id }))} className="absolute inset-0 z-[1] h-full w-full cursor-pointer opacity-0" data-testid={`variant-${s.key}-${v.id}`} />
                          <span className="min-w-0 px-1 pb-1">
                            <span className="block text-sm font-bold text-navy-900">{v.label}</span>
                            <span className="mt-0.5 block text-xs leading-4 text-graphite-700">{v.description}</span>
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
                </details>
              </li>
            );
          })}
        </ol>

        <section className="rounded-[var(--radius-panel)] border-2 border-dashed border-graphite-300 p-5">
          <h2 className="text-lg font-bold tracking-[-0.02em] text-navy-900">{S.unavailableTitle}</h2>
          <div>
            <p className="text-sm text-graphite-700">{S.unavailableNote}</p>
            <ul className="mt-2 flex flex-col gap-1 text-sm text-graphite-900" data-testid="unavailable-sections">
              {UNAVAILABLE_SECTIONS.map((u) => (
                <li key={u.id}><span className="font-medium">{u.label}.</span> <span className="text-graphite-700">{u.reason}</span></li>
              ))}
            </ul>
          </div>
        </section>
        </div>
        </div>

        <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] bg-navy-900 px-4 py-3 text-white shadow-e4 md:bottom-4 md:mr-48">
          <SubmitButton variant="secondary" pendingLabel={S.saving} disabled={!dirty}>{S.save}</SubmitButton>
          <span className="order-first text-sm font-semibold text-white" aria-live="polite" data-testid="dirty-state">{dirty ? S.statusDraftUnsaved : S.statusDraftSaved}</span>
        </div>
      </form>

      <PreviewPanel storeId={p.storeId} dirty={dirty} savedKey={p.initial} categories={p.categories} products={p.products} />

      <Panel hue="green" scene="shop" side title={S.publishTitle}>
        <div className="flex flex-col gap-3">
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
      </Panel>

      <VersionHistory storeId={p.storeId} versions={p.versions} canPublish={p.canPublish} />
    </div>
  );
}

function StatusBar({ dirty, liveVersion, unpublishedChanges }: { dirty: boolean; liveVersion: number | null; unpublishedChanges: boolean }) {
  const chip = "inline-flex min-h-9 items-center rounded-full border px-3.5 text-[0.8125rem] font-semibold";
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
    <Panel hue="sky" scene="writing" side title={S.historyTitle}>
      <div className="flex flex-col gap-3">
        {state.message && <Alert tone={state.ok ? "success" : "danger"}><span data-testid="rollback-message">{state.message}</span></Alert>}
        {versions.length === 0 ? (
          <p className="text-sm text-graphite-700" data-testid="history-empty">{S.historyEmpty}</p>
        ) : (
          <>
            <p className="text-xs text-graphite-500">{S.historyRestoreNote}</p>
            <ul className="grid gap-2" data-testid="version-list">
              {versions.map((v) => (
                <li key={v.version} className={cx("flex min-h-14 flex-wrap items-center gap-3 rounded-2xl px-4 py-2.5", v.isLive ? "bg-hue-soft" : "bg-graphite-50")} data-testid={`version-${v.version}`}>
                  <span className="text-sm font-medium text-graphite-900">Version {v.version}</span>
                  <span className="text-xs text-graphite-500">{v.action === "rollback" ? S.historyRollback(v.restoredFrom) : S.historyPublish} · {v.when}</span>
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
    </Panel>
  );
}
