import Link from "@/components/link";
import { formatDateTime } from "@/lib/format";
import { AUDIT_STATUS_LABEL } from "@/lib/ops-labels";
import { ActionForm, AField } from "@/components/commerce/action-form";
import { ButtonLink, PageHeader, buttonClass, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { createAuditAction } from "@/server/actions/ops";
import { listStockAudits } from "@/server/modules/stock-audit";
import { can } from "@/server/tenancy/permissions";
import { Icon, type IconName } from "@/components/icons";
import { Scene } from "@/components/art";
import { Panel } from "@/components/commerce/pieces";
import { loadCommercePage } from "../commerce-shared";

export const metadata = { title: "Stock count" };
const STATUS_ICON: Record<string, IconName> = { draft: "page", counting: "checklist", reviewed: "preview", applied: "check", cancelled: "close" };
export const dynamic = "force-dynamic";

export default async function StockAuditListPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const page = await loadCommercePage(storeId, "Stock count", "stock.audit");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, timezone } = page;
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Stock count" }];
  const audits = await listStockAudits(db, ctx, store.id);
  const open = audits.find((a) => a.status === "draft" || a.status === "counting" || a.status === "reviewed");
  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Stock count"
        description="Count what is on the shelf, compare it with the system, and correct the differences. Every correction is saved in the stock history with the reason Stock audit."
        actions={can(ctx.role, "counter.bill") && <ButtonLink href={`/app/stores/${store.id}/counter`} variant="secondary">Counter billing</ButtonLink>}
      />
      <div className="hue-marigold flex flex-col gap-5">
        <section className="grid items-center gap-5 overflow-hidden rounded-[var(--radius-panel)] bg-hue p-5 sm:grid-cols-[1fr_11rem] sm:p-7">
          {open ? (
            <div>
              <p className="text-sm font-semibold text-navy-900">A count is in progress</p>
              <h2 className="mt-1 break-words text-title-lg font-extrabold tracking-tight text-navy-900">{open.title}</h2>
              <p className="mb-4 mt-1 text-sm text-navy-900">{AUDIT_STATUS_LABEL[open.status]}</p>
              <Link className={buttonClass("primary", "min-h-12 rounded-full px-6 text-base")} href={`/app/stores/${store.id}/stock-audit/${open.id}`} data-testid="open-audit-link">Continue it <Icon name="next" size="sm" /></Link>
            </div>
          ) : (
            <div>
              <h2 className="text-title-lg font-extrabold tracking-tight text-navy-900">Start a new count</h2>
              <ol className="mb-4 mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium text-navy-900">
                {["Count the shelf", "See the differences", "Fix the stock"].map((t, i) => (
                  <li key={t} className="inline-flex items-center gap-1.5"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-bold text-hue-ink">{i + 1}</span>{t}</li>
                ))}
              </ol>
              <ActionForm action={createAuditAction} testId="create-audit-form" className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-white p-4 sm:max-w-md">
                <input type="hidden" name="storeId" value={store.id} />
                <AField label="Name (optional)" name="title" maxLength={100} hint="For example Shelf count, Friday." />
                <div><SubmitButton pendingLabel="Creating…" className="min-h-12 rounded-full px-6 text-base max-sm:w-full">Create stock count</SubmitButton></div>
              </ActionForm>
            </div>
          )}
          <Scene name="products" className="hidden h-44 w-44 justify-self-center sm:block" />
        </section>
        <Panel title="Earlier counts" icon="checklist">
          {audits.length === 0 ? (
            <p className="text-sm text-graphite-700">No stock counts yet.</p>
          ) : (
            <ul className="stagger grid gap-2.5 md:grid-cols-2">
              {audits.map((a) => (
                <li key={a.id}>
                  <Link href={`/app/stores/${store.id}/stock-audit/${a.id}`} className="flex min-h-16 items-center gap-3 rounded-2xl bg-graphite-50 p-3 transition-[transform,background-color] duration-200 ease-spring hover:-translate-y-0.5 hover:bg-hue-soft active:scale-[0.98]">
                    <span className={cx("flex h-11 w-11 shrink-0 items-center justify-center rounded-full", a.status === "applied" ? "bg-hue text-navy-950" : "bg-white text-hue-ink")}><Icon name={STATUS_ICON[a.status] ?? "checklist"} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-navy-900">{a.title}</span>
                      <span className="block text-xs text-graphite-700">{AUDIT_STATUS_LABEL[a.status]} · {formatDateTime(a.createdAt, timezone)}</span>
                    </span>
                    <Icon name="separator" size="sm" className="text-graphite-600" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
