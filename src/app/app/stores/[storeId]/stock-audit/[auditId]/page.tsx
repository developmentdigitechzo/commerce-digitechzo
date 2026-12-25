import { notFound } from "next/navigation";
import { AUDIT_STATUS_LABEL } from "@/lib/ops-labels";
import { ActionForm } from "@/components/commerce/action-form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { SubmitButton } from "@/components/submit-button";
import { Alert, ButtonLink, Card, PageHeader, inputClass } from "@/components/ui";
import { auditStepAction, saveCountsAction } from "@/server/actions/ops";
import { isDomainError } from "@/server/modules/errors";
import { getStockAudit } from "@/server/modules/stock-audit";
import { can } from "@/server/tenancy/permissions";
import { loadCommercePage } from "../../commerce-shared";


export const metadata = { title: "Stock count" };
export const dynamic = "force-dynamic";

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

      {audit.status === "draft" && (
        <Card className="mb-6 flex flex-col gap-3 p-4">
          <p className="text-sm text-graphite-800">Starting takes a list of every item with stock tracking on (up to 2,000). You then enter what you count on the shelf.</p>
          <div className="flex flex-wrap gap-3">
            <Step storeId={store.id} auditId={audit.id} step="start" label="Start counting" pending="Starting…" />
            <Step storeId={store.id} auditId={audit.id} step="cancel" label="Cancel count" pending="Cancelling…" variant="secondary" />
          </div>
        </Card>
      )}

      {audit.status === "counting" && (
        <>
          <Alert tone="info">Count what is physically on the shelf. Leave a box empty to skip an item: skipped items are never changed. Sales made while you count are not taken off your count, so pause billing or recount those items.</Alert>
          <ActionForm action={saveCountsAction} testId="counts-form" className="mt-4 flex flex-col gap-4">
            <input type="hidden" name="storeId" value={store.id} />
            <input type="hidden" name="auditId" value={audit.id} />
            <Card>
              <ul className="divide-y divide-graphite-200" data-testid="count-lines">
                {lines.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-2" data-testid="count-line">
                    <label htmlFor={`count-${l.variantId}`} className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-graphite-900">{l.label}</span>
                      <span className="block text-xs text-graphite-600">{l.sku}</span>
                    </label>
                    <input type="hidden" name={`had-${l.variantId}`} value={l.countedQty === null ? "0" : "1"} />
                    <input
                      id={`count-${l.variantId}`}
                      name={`count-${l.variantId}`}
                      data-testid={`count-${l.sku}`}
                      inputMode="numeric"
                      autoComplete="off"
                      defaultValue={l.countedQty ?? ""}
                      aria-label={`Counted quantity for ${l.sku}`}
                      className={`${inputClass()} w-24 text-right`}
                    />
                  </li>
                ))}
              </ul>
            </Card>
            <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-graphite-200 bg-white/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
              <SubmitButton pendingLabel="Saving…">Save counts</SubmitButton>
              <span className="text-sm text-graphite-600">{totals.counted} of {totals.lines} counted so far</span>
            </div>
          </ActionForm>
          <div className="mt-6 flex flex-wrap gap-3">
            <Step storeId={store.id} auditId={audit.id} step="review" label="Review differences" pending="Reviewing…" variant="secondary" />
            <Step storeId={store.id} auditId={audit.id} step="cancel" label="Cancel count" pending="Cancelling…" variant="secondary" />
          </div>
        </>
      )}

      {showReport && (
        <>
          <Card className="mb-4 p-4" >
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5" data-testid="audit-totals">
              <div><dt className="text-graphite-600">Counted</dt><dd className="font-semibold">{totals.counted}</dd></div>
              <div><dt className="text-graphite-600">Not counted</dt><dd className="font-semibold">{totals.uncounted}</dd></div>
              <div><dt className="text-graphite-600">With a difference</dt><dd className="font-semibold" data-testid="audit-variance-count">{totals.withVariance}</dd></div>
              <div><dt className="text-graphite-600">Short (units)</dt><dd className="font-semibold">{totals.shortUnits}</dd></div>
              <div><dt className="text-graphite-600">Extra (units)</dt><dd className="font-semibold">{totals.surplusUnits}</dd></div>
            </dl>
          </Card>
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm" data-testid="audit-report">
                <thead>
                  <tr className="border-b border-graphite-200 text-graphite-600">
                    <th scope="col" className="px-4 py-2 font-medium">Item</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">System</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">Counted</th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">Difference</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.filter((l) => l.countedQty !== null).map((l) => (
                    <tr key={l.id} className="border-b border-graphite-100" data-testid="audit-row" data-variance={l.variance}>
                      <td className="px-4 py-2"><span className="block">{l.label}</span><span className="block text-xs text-graphite-600">{l.sku}</span></td>
                      <td className="px-2 py-2 text-right tabular-nums">{l.systemQty}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{l.countedQty}</td>
                      <td className={`px-4 py-2 text-right font-semibold tabular-nums ${l.variance! < 0 ? "text-danger-700" : l.variance! > 0 ? "text-success-700" : "text-graphite-600"}`} data-testid={`variance-${l.sku}`}>{l.variance! > 0 ? `+${l.variance}` : l.variance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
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
          {audit.status === "applied" && <p className="mt-4 text-sm text-graphite-700" data-testid="audit-applied">Applied. This count is final and cannot be applied again.</p>}
        </>
      )}
      {audit.status === "cancelled" && <p className="text-sm text-graphite-700">This count was cancelled. No stock was changed.</p>}
    </>
  );
}
