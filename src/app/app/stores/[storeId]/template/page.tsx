import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getTemplateOverview, previewRollback, previewTemplate, type CapabilityView, type ChangePreview } from "@/server/modules/store-config";
import { isDomainError } from "@/server/modules/errors";
import type { ConfigArea, DiffItem } from "@/server/modules/template-types";
import { Alert, ButtonLink, Card, EmptyState, PageHeader, SectionTitle, buttonClass, cx } from "@/components/ui";
import { StatusGlyph } from "@/components/icons";
import { formatDateTime } from "@/lib/format";
import { ApplyForm, RollbackForm } from "./change-form";

export const metadata = { title: "Template" };

type Search = { preview?: string; mode?: string; rollback?: string; done?: string; v?: string };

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
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-graphite-200 bg-graphite-100 px-2 py-0.5 text-xs font-medium text-graphite-700">
        <StatusGlyph icon="clock" /> Planned
      </span>
    );
  }
  return c.enabled ? (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-success-700/20 bg-success-50 px-2 py-0.5 text-xs font-medium text-success-700">
      <StatusGlyph icon="check" /> Enabled
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-graphite-200 bg-graphite-100 px-2 py-0.5 text-xs font-medium text-graphite-700">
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
            <h3 className="mb-1 text-xs font-semibold text-graphite-500">{AREA_TITLES[area]}</h3>
            <ul className="divide-y divide-graphite-200 rounded-md border border-graphite-200">
              {rows.map((i) => (
                <li key={`${i.area}-${i.key}`} className="flex flex-col gap-0.5 px-3 py-2 text-sm sm:flex-row sm:items-baseline sm:gap-3" data-testid={`diff-${i.action}`}>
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
    <Card>
      <div className="border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="settings">{title}</SectionTitle>
      </div>
      <div className="flex flex-col gap-4 px-4 py-4" data-testid="preview">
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
    </Card>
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
      <div className="flex flex-col gap-5">
        {sp.done && (
          <Alert tone="success">
            {sp.done === "rolledback" ? `Configuration restored as version ${sp.v}.` : `Template applied as configuration version ${sp.v}.`}
          </Alert>
        )}

        <Card>
          <dl className="grid gap-4 px-4 py-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-medium text-graphite-500">Current template</dt>
              <dd className="mt-0.5 text-sm text-graphite-900" data-testid="active-template">{overview.activeTemplateName}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-graphite-500">Configuration version</dt>
              <dd className="mt-0.5 text-sm text-graphite-900" data-testid="current-version">{overview.currentVersion === 0 ? "None recorded yet (base defaults)" : `Version ${overview.currentVersion}`}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-graphite-500">Capabilities</dt>
              <dd className="mt-0.5 text-sm text-graphite-900">{overview.capabilities.length - planned} available, {planned} planned</dd>
            </div>
          </dl>
        </Card>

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

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="storefront">Choose a template</SectionTitle>
          </div>
          <ul className="divide-y divide-graphite-200">
            {overview.templates.map((t) => (
              <li key={t.id} className="flex flex-col gap-3 px-4 py-4" data-testid={`template-${t.id}`}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-graphite-900">
                      {t.name} {t.active && <span className="ml-1 text-xs font-medium text-success-700">Applied</span>}
                    </h3>
                    <p className="mt-0.5 max-w-prose text-sm text-graphite-700">{t.description}</p>
                  </div>
                  {canManage ? (
                    <Link href={`${base}?preview=${t.id}`} data-testid={`preview-${t.id}`} className={buttonClass("secondary", "shrink-0", "sm")}>
                      Preview changes
                    </Link>
                  ) : (
                    <span className="text-xs text-graphite-500">Ask an owner, admin or manager to apply templates.</span>
                  )}
                </div>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-medium text-graphite-500">Adds categories</dt>
                    <dd className="text-graphite-900">{t.categories.join(", ")}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-graphite-500">Records definitions for</dt>
                    <dd className="text-graphite-900">{[...t.optionAxes, ...t.attributes].join(", ")}</dd>
                  </div>
                </dl>
                {t.suggestions.note && <p className="text-xs text-graphite-500">{t.suggestions.note}</p>}
                <div>
                  <p className="text-xs font-medium text-graphite-500">{t.plannedCapabilities.length} planned capabilities (not built yet)</p>
                </div>
                <div className="rounded-md bg-graphite-50 px-3 py-2 text-xs text-graphite-700">
                  <p className="font-medium text-graphite-900">{t.onboarding.headline}</p>
                  <p>{t.onboarding.summary}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="settings">What your store can do</SectionTitle>
            <p className="mt-1 text-xs text-graphite-500">“Planned” means not built yet. It is listed so you can see the roadmap and does nothing today.</p>
          </div>
          <div className="flex flex-col gap-4 px-4 py-4" data-testid="capabilities">
            {layers.map((g) => (
              <div key={g.layer}>
                <h3 className="mb-1 text-xs font-semibold text-graphite-500">{LAYER_TITLES[g.layer]}</h3>
                <ul className="divide-y divide-graphite-200 rounded-md border border-graphite-200">
                  {g.items.map((c) => (
                    <li key={c.key} className="flex items-start justify-between gap-3 px-3 py-2" data-testid={`cap-${c.key}`} data-status={c.status}>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-graphite-900">
                          {c.name}
                          {c.wantedByTemplate && <span className="ml-2 text-xs font-normal text-graphite-500">wanted by your template</span>}
                        </div>
                        <p className="text-xs text-graphite-500">{c.description}</p>
                      </div>
                      <CapabilityBadge c={c} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="orders">Version history</SectionTitle>
          </div>
          {overview.history.length === 0 ? (
            <div className="px-4 py-4 text-sm text-graphite-700" data-testid="no-history">No version recorded yet. Your store uses the base defaults. Applying a template creates version 2 after recording the base as version 1.</div>
          ) : (
            <ol className="divide-y divide-graphite-200" data-testid="history">
              {overview.history.map((h) => (
                <li key={h.version} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between" data-testid={`version-${h.version}`}>
                  <div className="min-w-0 text-sm">
                    <div className="font-medium text-graphite-900">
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
        </Card>
      </div>
    </>
  );
}
