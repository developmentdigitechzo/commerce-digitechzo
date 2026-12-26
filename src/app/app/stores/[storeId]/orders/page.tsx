import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { listOrders } from "@/server/modules/orders";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, EmptyState, PageHeader, buttonClass, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { OrderRoad } from "@/components/commerce/journey";
import { ChipRow, Face, Pager, SearchField, ViewSwitch } from "@/components/commerce/pieces";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { isPickup, orderBadge } from "@/lib/pickup-words";
import { orderStatusMeta, paymentMethodLabel, paymentStatusMeta } from "@/lib/status";

export const metadata = { title: "Orders" };

const PAGE_SIZE = 24;
const FILTERS = ["all", "placed", "confirmed", "packed", "shipped", "delivered", "cancelled"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_ICON: Record<Filter, IconName> = { all: "layers", placed: "orders", confirmed: "check", packed: "products", shipped: "shipping", delivered: "home", cancelled: "error" };
const TH = "px-4 py-3 font-semibold";
const TD = "px-4 py-2.5 align-middle";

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
          body={store.platform === "woocommerce" ? "DigiTechzo does not create or edit orders for a connected store. Orders imported from WooCommerce are on the Connection page, read only." : "DigiTechzo does not create or edit orders for a connected store. Turning website events into orders is planned."}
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
  const table = one(sp.view) === "table";
  const href = (over: { status?: string; q?: string; page?: number; view?: "table" | "" }) => {
    const p = new URLSearchParams();
    const s = over.status ?? status;
    const query = over.q ?? q;
    if (s !== "all") p.set("status", s);
    if (query) p.set("q", query);
    if ((over.page ?? 1) > 1) p.set("page", String(over.page));
    if ((over.view ?? (table ? "table" : "")) === "table") p.set("view", "table");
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
      <div className="hue-coral">
        <ChipRow
          label="Filter by status"
          className="mb-4"
          items={FILTERS.map((f) => ({ href: href({ status: f }), label: f === "all" ? "All" : orderStatusMeta[f].label, active: f === status, icon: FILTER_ICON[f], testId: `filter-${f}` }))}
        />
        <div className="mb-5 flex flex-wrap items-center gap-2.5">
          <form method="get" role="search" className="flex w-full min-w-0 items-center gap-2 md:max-w-xl md:flex-1">
            {status !== "all" && <input type="hidden" name="status" value={status} />}
            {table && <input type="hidden" name="view" value="table" />}
            <SearchField id="order-q" label="Search orders" defaultValue={q} placeholder="Number, name or email" />
            <button type="submit" className={buttonClass("primary", "min-h-12 rounded-full")}>Search</button>
          </form>
          {q && <Link href={href({ q: "" })} className={buttonClass("ghost", "rounded-full")}>Clear</Link>}
          {result.rows.length > 0 && <span className="ml-auto"><ViewSwitch table={table} cardsHref={href({ page, view: "" })} tableHref={href({ page, view: "table" })} /></span>}
        </div>

        {result.rows.length === 0 ? (
          <EmptyState
            title={status === "all" && !q ? "No orders yet" : "No orders match"}
            body={status === "all" && !q ? "When a shopper places an order on your storefront it appears here. Nothing is shown until a real order exists." : "Try another status or search."}
            action={status === "all" && !q ? <ButtonLink href={`/app/stores/${store.id}/settings`} variant="secondary">Review checkout settings</ButtonLink> : undefined}
          />
        ) : (
          <>
            <ul className={cx("stagger grid gap-3 sm:gap-4 lg:grid-cols-2", table && "md:hidden")} data-testid="orders-cards">
              {result.rows.map((o) => (
                <li key={o.id} className="min-w-0">
                  <Link
                    href={`/app/stores/${store.id}/orders/${o.id}`}
                    className={cx(
                      "block h-full rounded-[var(--radius-card)] border bg-white p-4 shadow-e1 transition-[transform,box-shadow] duration-300 ease-spring hover:-translate-y-1 hover:shadow-e3 active:scale-[0.98]",
                      o.attentionReason ? "border-warning-700/50" : "border-graphite-200",
                    )}
                  >
                    <span className="flex items-start gap-3">
                      <Face name={o.contactName} className="h-12 w-12" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-hue-ink">#{o.orderNumber}</span>
                        <span className="block truncate font-bold text-navy-900">{o.contactName}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-xl font-extrabold leading-6 tracking-[-0.03em] text-navy-900 tabular">{formatMinor(o.totalMinor, o.currency)}</span>
                        <span className="text-xs text-graphite-600">{o.itemCount} item{o.itemCount === 1 ? "" : "s"}</span>
                      </span>
                    </span>
                    <span className="my-3 block rounded-2xl bg-graphite-50 px-1 py-2.5"><OrderRoad status={o.status} source={o.source} pickup={isPickup(o)} /></span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge meta={paymentStatusMeta[o.paymentStatus]} />
                      {o.attentionReason && <Attention />}
                      <span className="ml-auto text-xs text-graphite-600">{formatDateTime(o.placedAt, store.timezone)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {table && (
              <div className="hidden overflow-x-auto rounded-[var(--radius-card)] border border-graphite-200 bg-white shadow-e1 md:block">
                <table className="w-full text-left text-sm" data-testid="orders-table">
                  <thead className="bg-hue-soft text-xs text-hue-ink">
                    <tr>
                      <th scope="col" className={TH}>Order</th>
                      <th scope="col" className={TH}>Placed</th>
                      <th scope="col" className={TH}>Customer</th>
                      <th scope="col" className={TH}>Items</th>
                      <th scope="col" className={TH}>Payment</th>
                      <th scope="col" className={TH}>Status</th>
                      <th scope="col" className={cx(TH, "text-right")}>Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-graphite-200">
                    {result.rows.map((o) => (
                      <tr key={o.id} data-testid="order-row" className="transition-colors duration-150 hover:bg-hue-soft/40">
                        <td className={TD}>
                          <Link href={`/app/stores/${store.id}/orders/${o.id}`} className="inline-flex min-h-11 items-center font-bold text-hue-ink hover:underline">#{o.orderNumber}</Link>
                        </td>
                        <td className={cx(TD, "whitespace-nowrap text-graphite-700")}>{formatDateTime(o.placedAt, store.timezone)}</td>
                        <td className={cx(TD, "max-w-[14rem] truncate")}>{o.contactName}</td>
                        <td className={cx(TD, "tabular")}>{o.itemCount}</td>
                        <td className={TD}>
                          <span className="flex flex-col items-start gap-1">
                            <span className="text-xs text-graphite-600">{paymentMethodLabel[o.paymentMethod]}</span>
                            <StatusBadge meta={paymentStatusMeta[o.paymentStatus]} />
                            {o.attentionReason && <Attention />}
                          </span>
                        </td>
                        <td className={TD}><StatusBadge meta={orderBadge(o, orderStatusMeta)} /></td>
                        <td className={cx(TD, "text-right font-bold tabular")}>{formatMinor(o.totalMinor, o.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager testId="orders-count" prev={page > 1 ? href({ page: page - 1 }) : null} next={page < pages ? href({ page: page + 1 }) : null}>
              {result.total} {result.total === 1 ? "order" : "orders"} · page {page} of {pages}
            </Pager>
          </>
        )}
      </div>
    </>
  );
}

function Attention() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-warning-50 px-2 py-0.5 text-xs font-semibold text-warning-700" data-testid="order-attention-badge">
      <Icon name="warning" size="sm" /> Needs attention
    </span>
  );
}
