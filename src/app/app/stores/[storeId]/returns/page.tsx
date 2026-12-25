import Link from "next/link";
import { listReturns } from "@/server/modules/order-returns";
import type { ReturnStatus } from "@/server/db/schema";
import { can } from "@/server/tenancy/permissions";
import { ButtonLink, Card, EmptyState, PageHeader, cx } from "@/components/ui";
import { loadCommercePage } from "../commerce-shared";
import { RETURN_LABEL, ReturnCard } from "./return-card";

export const metadata = { title: "Returns" };

const FILTERS = ["all", "requested", "approved", "received", "refunded", "exchanged", "rejected"] as const;

export default async function ReturnsPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { storeId } = await params;
  const raw = (await searchParams).status;
  const one = Array.isArray(raw) ? raw[0] : raw;
  const status = (FILTERS as readonly string[]).includes(one ?? "") ? (one as (typeof FILTERS)[number]) : "all";
  const page = await loadCommercePage(storeId, "Returns", "orders.read");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, crumbs, currency, timezone } = page;
  const rows = await listReturns(db, ctx, store.id, { status: status as ReturnStatus | "all", limit: 100 });
  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Returns"
        description="Return and exchange requests from customers. Nothing is refunded or restocked until you say so."
        actions={<ButtonLink href={`/app/stores/${store.id}/orders`} variant="secondary">Orders</ButtonLink>}
      />
      <nav aria-label="Filter by state" className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={`/app/stores/${store.id}/returns${f === "all" ? "" : `?status=${f}`}`}
            aria-current={f === status ? "true" : undefined}
            className={cx("inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-sm md:min-h-9", f === status ? "border-navy-900 bg-navy-900 text-white" : "border-graphite-300 bg-white text-graphite-700 hover:bg-graphite-50")}
          >
            {f === "all" ? "All" : RETURN_LABEL[f]}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState
          title={status === "all" ? "No return requests" : "No returns in this state"}
          body={status === "all" ? "Customers can ask for a return from their order page once you set a return window under Tax, invoices and returns." : undefined}
          action={status === "all" ? <ButtonLink href={`/app/stores/${store.id}/tax`} variant="secondary">Set the return window</ButtonLink> : undefined}
        />
      ) : (
        <Card>
          <ul className="divide-y divide-graphite-200" data-testid="returns-list">
            {rows.map((r) => (
              <ReturnCard key={r.id} r={r} storeId={store.id} currency={currency} timezone={timezone} orderNumber={r.orderNumber} canManage={can(ctx.role, "returns.manage")} canRefund={can(ctx.role, "orders.refund")} />
            ))}
          </ul>
          {rows.length === 100 && <p className="border-t border-graphite-200 px-4 py-3 text-xs text-graphite-500">Showing the 100 most recent. Use the filters to narrow the list.</p>}
        </Card>
      )}
    </>
  );
}
