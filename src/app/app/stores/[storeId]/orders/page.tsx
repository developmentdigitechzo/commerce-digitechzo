import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { listOrders } from "@/server/modules/orders";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, Card, EmptyState, PageHeader, TableWrap, buttonClass, cx, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { orderStatusMeta, paymentMethodLabel, paymentStatusMeta } from "@/lib/status";

export const metadata = { title: "Orders" };

const PAGE_SIZE = 25;
const FILTERS = ["all", "placed", "confirmed", "packed", "shipped", "delivered", "cancelled"] as const;
type Filter = (typeof FILTERS)[number];

export default async function OrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { storeId } = await params;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Orders" }];

  if (store.mode !== "native") {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Orders" />
        <EmptyState
          title="Orders of a connected store live on its own platform"
          body="DigiTechzo does not create or edit orders for a connected store. Order import from connected stores is planned."
          action={<ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>}
        />
      </>
    );
  }
  if (!can(ctx.role, "orders.read")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Orders" />
        <EmptyState title="You do not have access to orders" body="Ask your workspace owner or an admin to change your role." action={<ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>} />
      </>
    );
  }

  const statusRaw = one(sp.status);
  const status: Filter = (FILTERS as readonly string[]).includes(statusRaw) ? (statusRaw as Filter) : "all";
  const q = one(sp.q).trim().slice(0, 100);
  const page = Math.max(1, Math.min(4000, Number.parseInt(one(sp.page), 10) || 1));
  const result = await listOrders(db, ctx, store.id, { status, q: q || undefined, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const pages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
  const href = (over: { status?: string; q?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = over.status ?? status;
    const query = over.q ?? q;
    if (s !== "all") p.set("status", s);
    if (query) p.set("q", query);
    if ((over.page ?? 1) > 1) p.set("page", String(over.page));
    const qs = p.toString();
    return `/app/stores/${store.id}/orders${qs ? `?${qs}` : ""}`;
  };

  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Orders"
        description="Orders placed on your DigiTechzo storefront. Payment and delivery status shown here is what you or the payment system recorded."
        actions={
          <>
            {can(ctx.role, "orders.create") && (
              <ButtonLink href={`/app/stores/${store.id}/orders/new`}>
                <span data-testid="new-order-link">New order</span>
              </ButtonLink>
            )}
            <ButtonLink href={`/app/stores/${store.id}/returns`} variant="secondary">
              Returns
            </ButtonLink>
            <ButtonLink href={`/app/stores/${store.id}/settings`} variant="secondary">
              Checkout settings
            </ButtonLink>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-3">
        <nav aria-label="Filter by status" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
          {FILTERS.map((f) => (
            <Link
              key={f}
              href={href({ status: f })}
              aria-current={f === status ? "true" : undefined}
              data-testid={`filter-${f}`}
              className={cx(
                "inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-sm md:min-h-9",
                f === status ? "border-navy-900 bg-navy-900 text-white" : "border-graphite-300 bg-white text-graphite-700 hover:bg-graphite-50",
              )}
            >
              {f === "all" ? "All" : orderStatusMeta[f].label}
            </Link>
          ))}
        </nav>
        <form method="get" role="search" className="flex flex-wrap gap-2">
          {status !== "all" && <input type="hidden" name="status" value={status} />}
          <label htmlFor="order-q" className="sr-only">Search orders</label>
          <input id="order-q" name="q" defaultValue={q} maxLength={100} placeholder="Order number, name or email" className="min-h-11 w-full max-w-sm rounded-md border border-graphite-400 bg-white px-3 text-base md:text-sm md:min-h-10" />
          <button type="submit" className={buttonClass("secondary")}>Search</button>
          {q && <Link href={href({ q: "" })} className={buttonClass("secondary")}>Clear</Link>}
        </form>
      </div>

      {result.rows.length === 0 ? (
        <EmptyState
          title={status === "all" && !q ? "No orders yet" : "No orders match"}
          body={status === "all" && !q ? "When a shopper places an order on your storefront it appears here. Nothing is shown until a real order exists." : "Try another status or search."}
          action={status === "all" && !q ? <ButtonLink href={`/app/stores/${store.id}/settings`} variant="secondary">Review checkout settings</ButtonLink> : undefined}
        />
      ) : (
        <Card>
          <ul className="divide-y divide-graphite-200 md:hidden" data-testid="orders-cards">
            {result.rows.map((o) => (
              <li key={o.id}>
                <Link href={`/app/stores/${store.id}/orders/${o.id}`} className="block px-4 py-3 hover:bg-graphite-50">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-graphite-900">#{o.orderNumber}</span>
                    <span className="tabular-nums text-sm font-medium">{formatMinor(o.totalMinor, o.currency)}</span>
                  </div>
                  <div className="mt-0.5 truncate text-sm text-graphite-700">{o.contactName}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <StatusBadge meta={orderStatusMeta[o.status]} />
                    <StatusBadge meta={paymentStatusMeta[o.paymentStatus]} />
                    {o.attentionReason && <span className="rounded border border-warning-700/30 bg-warning-50 px-1.5 py-0.5 text-xs font-medium text-warning-700" data-testid="order-attention-badge">Needs attention</span>}
                  </div>
                  <div className="mt-1 text-xs text-graphite-500">{formatDateTime(o.placedAt, store.timezone)}</div>
                </Link>
              </li>
            ))}
          </ul>
          <TableWrap className="hidden md:block">
            <table className={tableClass} data-testid="orders-table">
              <thead className={theadClass}>
                <tr>
                  <th scope="col" className={thClass}>Order</th>
                  <th scope="col" className={thClass}>Placed</th>
                  <th scope="col" className={thClass}>Customer</th>
                  <th scope="col" className={thClass}>Items</th>
                  <th scope="col" className={thClass}>Payment</th>
                  <th scope="col" className={thClass}>Status</th>
                  <th scope="col" className={`${thClass} text-right`}>Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-graphite-200">
                {result.rows.map((o) => (
                  <tr key={o.id} data-testid="order-row">
                    <td className={tdClass}>
                      <Link href={`/app/stores/${store.id}/orders/${o.id}`} className="font-medium text-accent-700 hover:underline">#{o.orderNumber}</Link>
                    </td>
                    <td className={`${tdClass} whitespace-nowrap text-graphite-700`}>{formatDateTime(o.placedAt, store.timezone)}</td>
                    <td className={`${tdClass} max-w-[14rem] truncate`}>{o.contactName}</td>
                    <td className={`${tdClass} tabular-nums`}>{o.itemCount}</td>
                    <td className={tdClass}>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-graphite-500">{paymentMethodLabel[o.paymentMethod]}</span>
                        <StatusBadge meta={paymentStatusMeta[o.paymentStatus]} />
                        {o.attentionReason && <span className="rounded border border-warning-700/30 bg-warning-50 px-1.5 py-0.5 text-xs font-medium text-warning-700" data-testid="order-attention-badge">Needs attention</span>}
                      </div>
                    </td>
                    <td className={tdClass}><StatusBadge meta={orderStatusMeta[o.status]} /></td>
                    <td className={`${tdClass} text-right tabular-nums`}>{formatMinor(o.totalMinor, o.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-graphite-200 px-4 py-3 text-sm">
            <span className="text-graphite-700" data-testid="orders-count">
              {result.total} {result.total === 1 ? "order" : "orders"} · page {page} of {pages}
            </span>
            <div className="flex gap-2">
              {page > 1 ? <Link href={href({ page: page - 1 })} className={buttonClass("secondary", undefined, "sm")}>Previous</Link> : null}
              {page < pages ? <Link href={href({ page: page + 1 })} className={buttonClass("secondary", undefined, "sm")}>Next</Link> : null}
            </div>
          </div>
        </Card>
      )}
    </>
  );
}
