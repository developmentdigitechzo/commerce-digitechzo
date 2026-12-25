import { listReturns } from "@/server/modules/order-returns";
import type { ReturnStatus } from "@/server/db/schema";
import { can } from "@/server/tenancy/permissions";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import type { IconName } from "@/components/icons";
import { ChipRow } from "@/components/commerce/pieces";
import { loadCommercePage } from "../commerce-shared";
import { RETURN_LABEL, ReturnCard } from "./return-card";

export const metadata = { title: "Returns" };

const FILTERS = ["all", "requested", "approved", "received", "refunded", "exchanged", "rejected"] as const;
const ICON: Record<(typeof FILTERS)[number], IconName> = { all: "layers", requested: "messages", approved: "check", received: "inventory", refunded: "billing", exchanged: "retry", rejected: "error" };
const SHORT: Partial<Record<(typeof FILTERS)[number], string>> = { all: "All", approved: "Approved" };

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
      <div className="hue-coral">
      <ChipRow
        label="Filter by state"
        className="mb-5"
        items={FILTERS.map((f) => ({ href: `/app/stores/${store.id}/returns${f === "all" ? "" : `?status=${f}`}`, label: SHORT[f] ?? RETURN_LABEL[f]!, active: f === status, icon: ICON[f] }))}
      />
      {rows.length === 0 ? (
        <EmptyState
          title={status === "all" ? "No return requests" : "No returns in this state"}
          body={status === "all" ? "Customers can ask for a return from their order page once you set a return window under Tax, invoices and returns." : undefined}
          action={status === "all" ? <ButtonLink href={`/app/stores/${store.id}/tax`} variant="secondary">Set the return window</ButtonLink> : undefined}
        />
      ) : (
        <>
          <ul className="stagger grid gap-4 xl:grid-cols-2 xl:items-start" data-testid="returns-list">
            {rows.map((r) => (
              <ReturnCard key={r.id} r={r} storeId={store.id} currency={currency} timezone={timezone} orderNumber={r.orderNumber} canManage={can(ctx.role, "returns.manage")} canRefund={can(ctx.role, "orders.refund")} />
            ))}
          </ul>
          {rows.length === 100 && <p className="py-3 text-xs text-graphite-700">Showing the 100 most recent. Use the filters to narrow the list.</p>}
        </>
      )}
      </div>
    </>
  );
}
