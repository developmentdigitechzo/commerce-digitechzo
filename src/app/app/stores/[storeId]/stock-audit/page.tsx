import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import { AUDIT_STATUS_LABEL } from "@/lib/ops-labels";
import { ActionForm, AField } from "@/components/commerce/action-form";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { createAuditAction } from "@/server/actions/ops";
import { listStockAudits } from "@/server/modules/stock-audit";
import { can } from "@/server/tenancy/permissions";
import { loadCommercePage } from "../commerce-shared";

export const metadata = { title: "Stock count" };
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
      {open ? (
        <Card className="mb-6 p-4">
          <p className="text-sm text-graphite-800">
            A count is in progress: <strong>{open.title}</strong> ({AUDIT_STATUS_LABEL[open.status]}).{" "}
            <Link className="font-medium text-accent-700 underline" href={`/app/stores/${store.id}/stock-audit/${open.id}`} data-testid="open-audit-link">Continue it</Link>
          </p>
        </Card>
      ) : (
        <Card className="mb-6 p-4">
          <h2 className="mb-2 text-sm font-semibold text-navy-900">Start a new count</h2>
          <ActionForm action={createAuditAction} testId="create-audit-form" className="flex flex-col gap-3 sm:max-w-md">
            <input type="hidden" name="storeId" value={store.id} />
            <AField label="Name (optional)" name="title" maxLength={100} hint="For example Shelf count, Friday." />
            <div><SubmitButton pendingLabel="Creating…">Create stock count</SubmitButton></div>
          </ActionForm>
        </Card>
      )}
      <Card>
        <div className="border-b border-graphite-200 px-4 py-3 text-sm font-semibold text-navy-900">Earlier counts</div>
        {audits.length === 0 ? (
          <p className="px-4 py-4 text-sm text-graphite-600">No stock counts yet.</p>
        ) : (
          <ul className="divide-y divide-graphite-200">
            {audits.map((a) => (
              <li key={a.id}>
                <Link href={`/app/stores/${store.id}/stock-audit/${a.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 hover:bg-graphite-50">
                  <span className="text-sm font-medium text-graphite-900">{a.title}</span>
                  <span className="text-xs text-graphite-600">{AUDIT_STATUS_LABEL[a.status]} · {formatDateTime(a.createdAt, timezone)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
