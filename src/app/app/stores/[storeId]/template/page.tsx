import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getTemplateOverview, previewRollback, previewTemplate, type CapabilityView, type ChangePreview } from "@/server/modules/store-config";
import { isDomainError } from "@/server/modules/errors";
import type { ConfigArea, DiffItem } from "@/server/modules/template-types";
import { Alert, ButtonLink, EmptyState, PageHeader, buttonClass, cx } from "@/components/ui";
import { Icon, StatusGlyph } from "@/components/icons";
import { HUE_SKETCH, MiniStore } from "@/components/studio/mini-store";
import { Panel } from "@/components/studio/panel";
import css from "@/components/studio/studio.module.css";
import { formatDateTime } from "@/lib/format";
import { ApplyForm, RollbackForm } from "./change-form";

export const metadata = { title: "Template" };

type Search = { preview?: string; mode?: string; rollback?: string; done?: string; v?: string };

const TILE_HUES = ["hue-sky", "hue-coral", "hue-violet", "hue-green"];
const LAYER_TITLES = { core: "Core commerce", archetype: "Variant-led retail", industry: "Industry", addon: "Add-ons" } as const;
const AREA_TITLES: Record<ConfigArea, string> = {
  capability: "Capability switches",
  planned_capability: "Planned capabilities (not built)",
  attribute: "Product attributes",
  option_axis: "Variant options",
  category: "Categories",
  commerce_setting: "Display settings",
  catalogue_suggestion: "Catalogue suggestions",
  automation_recipe: "Suggested automations (not activated)",
};
const ACTION_LABEL = { add: "Add", change: "Change", remove: "Remove", keep: "Keep yours" } as const;

function CapabilityBadge({ c }: { c: CapabilityView }) {
  if (c.status === "planned") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ring-graphite-300 text-graphite-700">
        <StatusGlyph icon="clock" /> Planned
      </span>
    );
  }
  return c.enabled ? (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-success-50 px-2.5 py-1 text-xs font-semibold text-success-700">
      <StatusGlyph icon="check" /> Enabled
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ring-graphite-300 text-graphite-700">
      <StatusGlyph icon="pause" /> Off
    </span>
  );
}

function DiffList({ items }: { items: DiffItem[] }) {
  const areas = Object.keys(AREA_TITLES) as ConfigArea[];
  return (
    <div className="flex flex-col gap-4">
      {areas.map((area) => {
        const rows = items.filter((i) => i.area === area);
        if (rows.length === 0) return null;
        return (
          <div key={area}>
            <h3 className="mb-1 text-sm font-bold text-navy-900">{AREA_TITLES[area]}</h3>
            <ul className="divide-y divide-dashed divide-graphite-300">
              {rows.map((i) => (
                <li key={`${i.area}-${i.key}`} className="flex flex-col gap-0.5 py-2 text-sm sm:flex-row sm:items-baseline sm:gap-3" data-testid={`diff-${i.action}`}>
                  <span className={cx("w-24 shrink-0 text-xs font-semibold", i.action === "keep" ? "text-warning-700" : i.action === "remove" ? "text-danger-700" : "text-graphite-900")}>{ACTION_LABEL[i.action]}</span>
                  <span className="min-w-0 flex-1 break-words">
                    <span className="font-medium text-graphite-900">{i.label}</span>
                    {i.from !== undefined && i.to !== undefined ? <span className="text-graphite-700">: {i.from} → {i.to}</span> : i.to ? <span className="text-graphite-700">: {i.to}</span> : i.from ? <span className="text-graphite-700">: {i.from}</span> : null}
                    {i.reason && <span className="block text-xs text-graphite-500">{i.reason}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function PreviewCard({ preview, children, title }: { preview: ChangePreview; children: React.ReactNode; title: string }) {
  const { counts } = preview;
  return (
    <section className="hue-marigold animate-rise-in rounded-[var(--radius-panel)] bg-hue-soft p-4 sm:p-8">
      <div className={`${css.receipt} mx-auto flex max-w-2xl flex-col gap-4 rounded-t-2xl bg-white px-5 pb-10 pt-6 sm:px-8`} data-testid="preview">
        <h2 className="border-b-2 border-dashed border-graphite-300 pb-4 text-2xl font-bold tracking-[-0.03em] text-navy-900">{title}</h2>
        <dl aria-hidden="true" className="stagger grid grid-cols-5 gap-1.5 text-center">
          {(
            [
              ["add", counts.added],
              ["change", counts.changed],
              ["remove", counts.removed],
              ["kept", counts.kept],
              ["in place", counts.unchanged],
            ] as const
          ).map(([k, n]) => (
            <div key={k} className="flex flex-col-reverse rounded-xl bg-graphite-50 py-2">
              <dt className="text-[0.6875rem] font-medium text-graphite-700">{k}</dt>
              <dd className="text-2xl font-bold tracking-[-0.04em] text-navy-900 tabular">{n}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-graphite-700" data-testid="preview-counts">
          Nothing has been changed yet. If you continue: {counts.added} to add, {counts.changed} to change, {counts.removed} to remove, {counts.kept} of yours kept, {counts.unchanged} already in place.
        </p>
        {preview.diff.items.length > 0 ? <DiffList items={preview.diff.items} /> : <Alert tone="info">No differences to list.</Alert>}
        <ul className="list-disc pl-5 text-xs text-graphite-700">
          {preview.diff.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        {preview.hasChanges ? children : <Alert tone="info">Nothing to change: this store already has everything in this configuration.</Alert>}
      </div>
    </section>
  );
}

export default async function TemplatePage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Search> }) {
  const { storeId } = await params;
  const sp = await searchParams;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Template" }];
  const back = <ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>;

  if (store.mode !== "native") {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Template" />
        <EmptyState title="Connected stores keep their own setup" body="Templates apply to stores created in DigiTechzo. Your connected website is not changed." action={back} />
      </>
    );
  }

  const overview = await getTemplateOverview(db, ctx, store.id);
  const canManage = can(ctx.role, "template.manage");

  let preview: ChangePreview | null = null;
  let previewError: string | null = null;
  let previewKind: { type: "apply"; templateId: string; mode: "additive" | "override" } | { type: "rollback"; version: number } | null = null;
  if (canManage && sp.preview) {
    const mode = sp.mode === "override" ? "override" : "additive";
    previewKind = { type: "apply", templateId: sp.preview, mode };
    preview = await previewTemplate(db, ctx, store.id, { templateId: sp.preview, mode }).catch((e) => {
      if (isDomainError(e)) {
        previewError = e.message;
        return null;
      }
      throw e;
    });
  } else if (canManage && sp.rollback) {
    const version = Number.parseInt(sp.rollback, 10);
    previewKind = { type: "rollback", version };
    preview = await previewRollback(db, ctx, store.id, { version }).catch((e) => {
      if (isDomainError(e)) {
        previewError = e.message;
        return null;
      }
      throw e;
    });
  }

  const base = `/app/stores/${store.id}/template`;
  const layers = (["core", "archetype", "industry", "addon"] as const).map((l) => ({ layer: l, items: overview.capabilities.filter((c) => c.layer === l) })).filter((g) => g.items.length > 0);
  const planned = overview.capabilities.filter((c) => c.status === "planned").length;

  return (
    <>
      <PageHeader breadcrumb={crumbs} title="Template" description="Pick a starting setup for your kind of business. You see exactly what changes before anything is applied, and you can roll back." />
      <div className="flex flex-col gap-8">
        {sp.done && (
          <Alert tone="success">
            {sp.done === "rolledback" ? `Configuration restored as version ${sp.v}.` : `Template applied as configuration version ${sp.v}.`}
          </Alert>
        )}

        <dl className="stagger grid grid-cols-2 gap-3 lg:grid-cols-[1.6fr_1fr_1fr]">
          <div className="hue-pink relative col-span-2 overflow-hidden rounded-[var(--radius-panel)] bg-hue p-5 text-navy-900 lg:col-span-1">
            <Icon name="template" size="xl" className="absolute right-6 top-1/2 -translate-y-1/2 scale-[3] opacity-20" />
            <dt className="text-sm font-semibold">Current template</dt>
            <dd className="mt-1 text-[2rem] font-bold leading-9 tracking-[-0.04em]" data-testid="active-template">{overview.activeTemplateName}</dd>
          </div>
          <div className="hue-sky rounded-[var(--radius-panel)] bg-hue-soft p-5">
            <dt className="text-sm font-medium text-graphite-700">Configuration version</dt>
            <dd className="mt-1 text-xl font-bold leading-7 tracking-[-0.03em] text-hue-ink" data-testid="current-version">{overview.currentVersion === 0 ? "None recorded yet (base defaults)" : `Version ${overview.currentVersion}`}</dd>
          </div>
          <div className="hue-green rounded-[var(--radius-panel)] bg-hue-soft p-5">
            <dt className="text-sm font-medium text-graphite-700">Capabilities</dt>
            <dd className="mt-1 text-xl font-bold leading-7 tracking-[-0.03em] text-hue-ink">{overview.capabilities.length - planned} available, {planned} planned</dd>
          </div>
        </dl>

        {preview && previewKind?.type === "apply" && (
          <PreviewCard preview={preview} title={`Preview: ${preview.template.name}`}>
            <div className="flex flex-col gap-3 border-t border-graphite-200 pt-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium text-graphite-900">How to apply:</span>
                <Link href={`${base}?preview=${previewKind.templateId}&mode=additive`} aria-current={previewKind.mode === "additive" ? "true" : undefined} className={buttonClass(previewKind.mode === "additive" ? "primary" : "secondary", undefined, "sm")}>Add missing only (recommended)</Link>
                <Link href={`${base}?preview=${previewKind.templateId}&mode=override`} aria-current={previewKind.mode === "override" ? "true" : undefined} className={buttonClass(previewKind.mode === "override" ? "primary" : "secondary", undefined, "sm")}>Override my values</Link>
              </div>
              <ApplyForm
                storeId={store.id}
                templateId={previewKind.templateId}
                mode={previewKind.mode}
                expectedVersion={preview.fromVersion}
                nextVersion={preview.nextVersion}
                label={previewKind.mode === "override" ? "Apply and override" : "Apply template"}
              />
              <Link href={base} className="text-sm font-medium text-accent-700 hover:underline">Cancel</Link>
            </div>
          </PreviewCard>
        )}
        {preview && previewKind?.type === "rollback" && (
          <PreviewCard preview={preview} title={`Preview: restore version ${previewKind.version}`}>
            <div className="flex flex-col gap-3 border-t border-graphite-200 pt-4">
              <RollbackForm storeId={store.id} version={previewKind.version} expectedVersion={preview.fromVersion} nextVersion={preview.nextVersion} />
              <Link href={base} className="text-sm font-medium text-accent-700 hover:underline">Cancel</Link>
            </div>
          </PreviewCard>
        )}
        {previewError && (
          <Alert tone="danger">
            {previewError} <Link href={base} className="font-medium underline">Back to templates</Link>
          </Alert>
        )}

        <section>
          <h2 className="text-headline text-navy-900">Choose a template</h2>
          <ul className="mt-4 grid gap-5">
            {overview.templates.map((t, i) => (
              <li
                key={t.id}
                className={cx(TILE_HUES[i % TILE_HUES.length], "reveal group/tpl flex flex-col overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2 lg:grid lg:grid-cols-[1.15fr_1fr]", t.active && "ring-[3px] ring-hue-ink")}
                data-testid={`template-${t.id}`}
              >
                <div className="relative h-56 overflow-hidden bg-hue-soft px-6 pt-7 sm:px-10 lg:h-auto lg:pt-12">
                  <span aria-hidden="true" className="absolute -bottom-24 -right-16 h-64 w-64 rounded-full bg-hue opacity-60" />
                  <MiniStore
                    t={HUE_SKETCH}
                    name={store.name}
                    nav={t.categories.slice(0, 5)}
                    sections={[
                      { key: "featured_products", variant: "grid" },
                      { key: "hero", variant: "split" },
                    ]}
                    size="0.85rem"
                    className="relative rounded-t-2xl shadow-e4 transition-transform duration-500 ease-spring group-hover/tpl:-translate-y-2"
                  />
                </div>
                <div className="flex flex-1 flex-col gap-4 p-5 sm:p-6">
                  <div>
                    <h3 className="flex flex-wrap items-center gap-2 text-2xl font-bold leading-7 tracking-[-0.03em] text-navy-900">
                      {t.name}
                      {t.active && <span className="rounded-full bg-success-50 px-2.5 py-1 text-xs font-semibold tracking-normal text-success-700">Applied</span>}
                    </h3>
                    <p className="mt-1.5 text-sm leading-6 text-graphite-700">{t.description}</p>
                  </div>
                  <dl className="grid gap-4 text-sm">
                    <div>
                      <dt className="text-[0.8125rem] font-medium text-graphite-600">Adds categories</dt>
                      <dd className="mt-1.5 flex flex-wrap gap-1.5">{t.categories.map((c) => <span key={c} className="rounded-full bg-hue-soft px-3 py-1 text-[0.8125rem] font-semibold text-hue-ink">{c}</span>)}</dd>
                    </div>
                    <div>
                      <dt className="text-[0.8125rem] font-medium text-graphite-600">Records definitions for</dt>
                      <dd className="mt-1 text-graphite-900">{[...t.optionAxes, ...t.attributes].join(", ")}</dd>
                    </div>
                  </dl>
                  <p className="text-[0.8125rem] leading-5 text-graphite-700">
                    <span className="font-bold text-navy-900">{t.onboarding.headline}</span> {t.onboarding.summary}
                  </p>
                  {t.suggestions.note && <p className="text-xs leading-5 text-graphite-600">{t.suggestions.note}</p>}
                  <p className="text-xs text-graphite-600">{t.plannedCapabilities.length} planned capabilities (not built yet)</p>
                  <div className="mt-auto">
                    {canManage ? (
                      <Link href={`${base}?preview=${t.id}`} data-testid={`preview-${t.id}`} className={buttonClass("primary", "w-full", "lg")}>
                        Preview changes
                      </Link>
                    ) : (
                      <span className="text-xs text-graphite-600">Ask an owner, admin or manager to apply templates.</span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <Panel hue="green" scene="count" title="What your store can do" note="“Planned” means not built yet. It is listed so you can see the roadmap and does nothing today.">
          <div className="flex flex-col gap-7" data-testid="capabilities">
            {layers.map((g) => (
              <div key={g.layer}>
                <h3 className="mb-3 text-lg font-bold tracking-[-0.02em] text-navy-900">{LAYER_TITLES[g.layer]}</h3>
                <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {g.items.map((c) => (
                    <li key={c.key} className={cx("flex flex-col-reverse items-start justify-end gap-2.5 rounded-[var(--radius-card)] p-4", c.status === "planned" ? "border-2 border-dashed border-graphite-300" : c.enabled ? "bg-hue-soft" : "bg-graphite-50")} data-testid={`cap-${c.key}`} data-status={c.status}>
                      <div className="min-w-0">
                        <div className="text-[0.9375rem] font-bold leading-5 text-navy-900">
                          {c.name}
                          {c.wantedByTemplate && <span className="ml-2 text-xs font-medium text-hue-ink">wanted by your template</span>}
                        </div>
                        <p className="mt-0.5 text-[0.8125rem] leading-[1.125rem] text-graphite-700">{c.description}</p>
                      </div>
                      <CapabilityBadge c={c} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Panel>

        <Panel hue="sky" scene="writing" title="Version history" note="Every setup you applied is kept. Go back any time.">
          {overview.history.length === 0 ? (
            <div className="text-sm text-graphite-700" data-testid="no-history">No version recorded yet. Your store uses the base defaults. Applying a template creates version 2 after recording the base as version 1.</div>
          ) : (
            <ol className="relative grid gap-5 before:absolute before:bottom-6 before:left-[1.1875rem] before:top-6 before:border-l-[3px] before:border-dotted before:border-hue" data-testid="history">
              {overview.history.map((h) => (
                <li key={h.version} className="relative flex flex-col gap-2 pl-14 sm:flex-row sm:items-center sm:justify-between" data-testid={`version-${h.version}`}>
                  <span aria-hidden="true" className={cx("absolute left-0 top-0 flex h-10 w-10 items-center justify-center rounded-full text-base font-bold ring-4 ring-white", h.active ? "bg-hue text-navy-900" : "bg-graphite-100 text-graphite-700")}>{h.version}</span>
                  <div className="min-w-0 text-sm">
                    <div className="text-base font-bold text-navy-900">
                      Version {h.version}: {h.templateName}
                      {h.active && <span className="ml-2 text-xs font-medium text-success-700">Active</span>}
                    </div>
                    <p className="text-xs text-graphite-500">
                      {h.source === "provision" ? "Created with the store" : h.source === "rollback" ? `Restored version ${h.rolledBackTo}` : h.mode === "override" ? "Applied (override)" : "Applied (add missing only)"}
                      {h.appliedByName ? ` by ${h.appliedByName}` : ""} · {formatDateTime(h.createdAt, store.timezone)}
                      {h.source !== "provision" && ` · ${h.counts.added} added, ${h.counts.changed} changed, ${h.counts.removed} removed, ${h.counts.kept} kept`}
                    </p>
                  </div>
                  {canManage && !h.active && (
                    <Link href={`${base}?rollback=${h.version}`} data-testid={`rollback-${h.version}`} className={buttonClass("secondary", "shrink-0", "sm")}>
                      Preview restore
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
    </>
  );
}
