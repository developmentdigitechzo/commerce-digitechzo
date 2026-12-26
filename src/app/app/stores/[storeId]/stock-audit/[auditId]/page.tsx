import { notFound } from "next/navigation";
import { AUDIT_STATUS_LABEL } from "@/lib/ops-labels";
import { ActionForm } from "@/components/commerce/action-form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { SubmitButton } from "@/components/submit-button";
import { Alert, ButtonLink, PageHeader, cx } from "@/components/ui";
import { auditStepAction, saveCountsAction } from "@/server/actions/ops";
import { isDomainError } from "@/server/modules/errors";
import { getStockAudit } from "@/server/modules/stock-audit";
import { can } from "@/server/tenancy/permissions";
import { Icon } from "@/components/icons";
import { Journey, type Stop } from "@/components/commerce/journey";
import { ProductPicture, commerceCss as css } from "@/components/commerce/pieces";
import { loadCommercePage } from "../../commerce-shared";
import { CountBoard } from "./count-board";

export const metadata = { title: "Stock count" };
export const dynamic = "force-dynamic";

const STOPS: Stop[] = [
  { key: "draft", label: "Ready", icon: "page" },
  { key: "counting", label: "Counting", icon: "checklist" },
  { key: "reviewed", label: "Differences", icon: "preview" },
  { key: "applied", label: "Stock fixed", icon: "check" },
];

function Step({ storeId, auditId, step, label, pending, variant = "primary" }: { storeId: string; auditId: string; step: string; label: string; pending: string; variant?: "primary" | "secondary" | "danger" }) {
  return (
    <ActionForm action={auditStepAction} testId={`audit-${step}-form`} className="flex flex-col gap-2">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="auditId" value={auditId} />
      <input type="hidden" name="step" value={step} />
      <div><SubmitButton variant={variant} pendingLabel={pending}>{label}</SubmitButton></div>
    </ActionForm>
  );
}

export default async function StockAuditPage({ params }: { params: Promise<{ storeId: string; auditId: string }> }) {
  const { storeId, auditId } = await params;
  const page = await loadCommercePage(storeId, "Stock count", "stock.audit");
  if (page.blocked) return page.blocked;
  const { ctx, db, store } = page;
  const r = await getStockAudit(db, ctx, store.id, auditId).catch((e) => {
    if (isDomainError(e) && (e.code === "not_found" || e.code === "validation")) notFound();
    throw e;
  });
  const { audit, lines, totals } = r;
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Stock count", href: `/app/stores/${store.id}/stock-audit` }, { label: audit.title }];
  const canApply = can(ctx.role, "catalogue.write");
  const showReport = audit.status === "reviewed" || audit.status === "applied";
  return (
    <>
      <PageHeader breadcrumb={crumbs} title={audit.title} description={`Status: ${AUDIT_STATUS_LABEL[audit.status]}.`} actions={<ButtonLink href={`/app/stores/${store.id}/stock-audit`} variant="secondary">All counts</ButtonLink>} />
      <div data-testid="audit-status" data-status={audit.status} className="sr-only">{audit.status}</div>
      <div className="hue-marigold">
      {audit.status !== "cancelled" && (
        <div className="mb-5 rounded-[var(--radius-panel)] bg-navy-900 px-1 py-5 sm:px-6"><Journey label="Stock count progress" stops={STOPS} current={audit.status} size="lg" /></div>
      )}

      {audit.status === "draft" && (
        <div className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-graphite-200 bg-white p-5 shadow-e1">
          <p className="max-w-prose text-graphite-900">Starting takes a list of every item with stock tracking on (up to 2,000). You then enter what you count on the shelf.</p>
          <div className="flex flex-wrap gap-3">
            <Step storeId={store.id} auditId={audit.id} step="start" label="Start counting" pending="Starting…" />
            <Step storeId={store.id} auditId={audit.id} step="cancel" label="Cancel count" pending="Cancelling…" variant="secondary" />
          </div>
        </div>
      )}

      {audit.status === "counting" && (
        <>
          <Alert tone="info">Count what is physically on the shelf. Leave a box empty to skip an item: skipped items are never changed. Sales made while you count are not taken off your count, so pause billing or recount those items.</Alert>
          <ActionForm action={saveCountsAction} testId="counts-form" className="mt-4 flex flex-col gap-4">
            <input type="hidden" name="storeId" value={store.id} />
            <input type="hidden" name="auditId" value={audit.id} />
            <CountBoard lines={lines.map((l) => ({ id: l.id, variantId: l.variantId, sku: l.sku, label: l.label, countedQty: l.countedQty }))} saved={totals.counted} />
            {/* Same form as the counts: reviewing saves what is typed first, so nothing typed is lost. */}
            <div><SubmitButton name="next" value="review" variant="secondary" pendingLabel="Saving…">Review differences</SubmitButton></div>
          </ActionForm>
          <div className="mt-6 flex flex-wrap gap-3">
            <Step storeId={store.id} auditId={audit.id} step="cancel" label="Cancel count" pending="Cancelling…" variant="secondary" />
          </div>
        </>
      )}

      {showReport && (
        <>
          <dl className="stagger mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-5" data-testid="audit-totals">
            {[
              { k: "Counted", v: totals.counted, id: undefined, cls: "bg-white border border-graphite-200" },
              { k: "Not counted", v: totals.uncounted, id: undefined, cls: "bg-white border border-graphite-200" },
              { k: "With a difference", v: totals.withVariance, id: "audit-variance-count", cls: "bg-hue-soft max-sm:col-span-2 max-sm:row-start-1" },
              { k: "Short (units)", v: totals.shortUnits, id: undefined, cls: totals.shortUnits > 0 ? "bg-danger-50" : "bg-white border border-graphite-200" },
              { k: "Extra (units)", v: totals.surplusUnits, id: undefined, cls: totals.surplusUnits > 0 ? "bg-success-50" : "bg-white border border-graphite-200" },
            ].map((t) => (
              <div key={t.k} className={cx("rounded-[var(--radius-card)] p-4", t.cls)}>
                <dt className="text-xs font-semibold text-graphite-700">{t.k}</dt>
                <dd className="mt-1 text-3xl font-extrabold tracking-[-0.03em] text-navy-900 tabular" data-testid={t.id}>{t.v}</dd>
              </div>
            ))}
          </dl>
          <ul className="stagger grid gap-3 md:grid-cols-2" data-testid="audit-report">
            {lines.filter((l) => l.countedQty !== null).map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius-card)] border border-graphite-200 bg-white p-3 shadow-e1" data-testid="audit-row" data-variance={l.variance}>
                <ProductPicture name={l.label} className="h-12 w-12 shrink-0 rounded-2xl" />
                <span className="min-w-[7rem] flex-1">
                  <span className="line-clamp-2 break-words text-sm font-semibold leading-5 text-navy-900">{l.label}</span>
                  <span className="block break-all font-mono text-xs text-graphite-700">{l.sku}</span>
                </span>
                <span className="ml-auto flex items-center gap-2.5 text-center">
                  <span><span className="block text-xs text-graphite-700">System</span><span className="text-lg font-bold tabular">{l.systemQty}</span></span>
                  <Icon name="next" size="sm" className="text-graphite-500" />
                  <span><span className="block text-xs text-graphite-700">Counted</span><span className="text-lg font-bold tabular">{l.countedQty}</span></span>
                  <span>
                    <span className="sr-only">Difference</span>
                    <span className={cx("inline-flex h-11 min-w-12 items-center justify-center rounded-full px-2.5 text-lg font-extrabold tabular", l.variance! < 0 ? "bg-danger-50 text-danger-700" : l.variance! > 0 ? "bg-success-50 text-success-700" : "bg-graphite-100 text-graphite-700")} data-testid={`variance-${l.sku}`}>{l.variance! > 0 ? `+${l.variance}` : l.variance}</span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {audit.status === "reviewed" && (
            <div className="mt-6 flex flex-wrap items-start gap-3">
              {canApply ? (
                <ConfirmDialog triggerLabel="Apply to stock" triggerVariant="primary" tone="neutral" title="Apply this count to stock?" description={`Stock changes for ${totals.withVariance} item${totals.withVariance === 1 ? "" : "s"}. Each change is saved in the stock history. This can only be done once.`}>
                  <Step storeId={store.id} auditId={audit.id} step="apply" label="Apply to stock" pending="Applying…" />
                </ConfirmDialog>
              ) : (
                <p className="max-w-md text-sm text-graphite-700">Only an owner, admin or manager can apply a count to stock. Ask one of them to open this page.</p>
              )}
              <Step storeId={store.id} auditId={audit.id} step="recount" label="Recount" pending="Reopening…" variant="secondary" />
              <Step storeId={store.id} auditId={audit.id} step="cancel" label="Cancel count" pending="Cancelling…" variant="secondary" />
            </div>
          )}
          {audit.status === "applied" && (
            <p className="mt-5 flex items-center gap-3 rounded-[var(--radius-card)] bg-success-50 p-4 font-semibold text-success-700" data-testid="audit-applied">
              <span className={cx(css.stamp, "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success-700 text-white")}><Icon name="check" /></span>
              Applied. This count is final and cannot be applied again.
            </p>
          )}
        </>
      )}
      {audit.status === "cancelled" && <p className="text-sm text-graphite-700">This count was cancelled. No stock was changed.</p>}
      </div>
    </>
  );
}
