import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getCustomerDetail } from "@/server/modules/customers";
import { isDomainError } from "@/server/modules/errors";
import { KeyValue, PageHeader } from "@/components/ui";
import { Face, Panel, Stars } from "@/components/commerce/pieces";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { orderBadge } from "@/lib/pickup-words";
import { orderStatusMeta, paymentStatusMeta } from "@/lib/status";

export const metadata = { title: "Customer" };

const REVIEW_LABEL = { pending: "Waiting for your check", approved: "Published", hidden: "Hidden" } as const;

export default async function CustomerPage({ params }: { params: Promise<{ storeId: string; customerId: string }> }) {
  const { storeId, customerId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  if (store.mode !== "native" || !can(ctx.role, "customers.read")) notFound();
  const d = await getCustomerDetail(db, ctx, store.id, customerId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const c = d.customer;
  const crumbs = [
    { label: "Stores", href: "/app/stores" },
    { label: store.name, href: `/app/stores/${store.id}` },
    { label: "Customers", href: `/app/stores/${store.id}/customers` },
    { label: c.name },
  ];
  const consent =
    d.emailConsentRecord === "granted"
      ? "Agreed to email offers"
      : d.emailConsentRecord === "revoked"
        ? "Withdrew agreement to email offers"
        : c.marketingConsent
          ? "Ticked the offers box at checkout"
          : "Has not agreed to offers";
  return (
    <>
      <PageHeader breadcrumb={crumbs} title={c.name} description="What this store knows about the customer, from real orders and their own account." />
      <div className="hue-violet grid gap-5 lg:grid-cols-[20rem_1fr] lg:items-start">
        <section aria-label="Contact" className="overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2 lg:sticky lg:top-24">
          <div className="relative h-24 overflow-hidden bg-hue-soft">
            <span aria-hidden="true" className="absolute -right-6 -top-10 h-32 w-32 rounded-full bg-hue opacity-30" />
            <span aria-hidden="true" className="absolute -bottom-12 left-6 h-24 w-24 rounded-full bg-hue opacity-20" />
          </div>
          <div className="px-5 pb-5">
            <Face name={c.name} className="relative -mt-14 h-28 w-28 animate-pop ring-[6px] ring-white" />
            <dl className="mt-4 flex flex-col gap-3">
              <KeyValue label="Email"><span className="break-all">{c.email ?? "None saved"}</span></KeyValue>
              <KeyValue label="Phone">{c.phone ?? "None saved"}</KeyValue>
              <KeyValue label="First seen">{formatDateTime(c.createdAt, store.timezone)}</KeyValue>
              <KeyValue label="Offers and news"><span data-testid="customer-consent">{consent}</span></KeyValue>
              <KeyValue label="Shopper account">
                <span data-testid="customer-account">
                  {d.account
                    ? d.account.deletionRequestedAt
                      ? `Asked to delete the account on ${formatDateTime(d.account.deletionRequestedAt, store.timezone)}`
                      : d.account.emailVerified
                        ? `Yes, since ${formatDateTime(d.account.createdAt, store.timezone)}`
                        : "Created, email not confirmed yet"
                    : "No account (guest checkout)"}
                </span>
              </KeyValue>
            </dl>
          </div>
        </section>

        <div className="flex min-w-0 flex-col gap-5">
          <dl className="stagger grid gap-3 sm:grid-cols-[10rem_1fr]">
            <div className="hue-coral rounded-[var(--radius-card)] bg-hue-soft p-4">
              <dt className="text-sm font-medium text-hue-ink">Orders placed</dt>
              <dd className="mt-1 text-4xl font-extrabold tracking-[-0.04em] text-navy-900 tabular"><span data-testid="customer-order-count">{d.orderCount}</span></dd>
            </div>
            <div className="hue-green rounded-[var(--radius-card)] bg-hue-soft p-4">
              <dt className="text-sm font-medium text-hue-ink">Order value (cancelled orders left out)</dt>
              <dd className="mt-1 text-2xl font-extrabold tracking-[-0.03em] text-navy-900 tabular">
                {d.totals === null ? (
                  <span className="text-base font-medium tracking-normal">Your role does not show amounts</span>
                ) : d.totals.length === 0 ? (
                  <span className="text-base font-medium tracking-normal">No orders to add up</span>
                ) : (
                  <span data-testid="customer-totals">{d.totals.map((t) => `${formatMinor(t.totalMinor, t.currency)} (${t.orders} ${t.orders === 1 ? "order" : "orders"})`).join(" · ")}</span>
                )}
              </dd>
            </div>
          </dl>
          <Panel title="Orders" icon="orders" hue="hue-coral">
            {d.recentOrders.length === 0 ? (
              <p className="text-sm text-graphite-700">This customer has not placed an order yet.</p>
            ) : (
              <ul className="stagger flex flex-col gap-2.5" data-testid="customer-orders">
                {d.recentOrders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl bg-graphite-50 px-4 py-2.5 text-sm">
                    {can(ctx.role, "orders.read") ? (
                      <Link href={`/app/stores/${store.id}/orders/${o.id}`} className="inline-flex min-h-11 items-center text-lg font-extrabold text-hue-ink underline-offset-4 hover:underline">#{o.orderNumber}</Link>
                    ) : (
                      <span className="text-lg font-extrabold">#{o.orderNumber}</span>
                    )}
                    <span className="text-xs text-graphite-700">{formatDateTime(o.placedAt, store.timezone)}</span>
                    <span className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                      <StatusBadge meta={orderBadge(o, orderStatusMeta)} />
                      <StatusBadge meta={paymentStatusMeta[o.paymentStatus]} />
                      {d.totals !== null && <span className="ml-1 font-bold text-navy-900 tabular">{formatMinor(o.totalMinor, o.currency)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {d.orderCount > d.recentOrders.length && <p className="mt-2 text-xs text-graphite-700">Showing the {d.recentOrders.length} most recent orders.</p>}
          </Panel>
          <Panel title="Reviews" icon="star" hue="hue-marigold">
            {d.reviews.length === 0 ? (
              <p className="text-sm text-graphite-700">No reviews from this customer.</p>
            ) : (
              <ul className="flex flex-col gap-2.5" data-testid="customer-reviews">
                {d.reviews.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-graphite-50 px-4 py-3 text-sm">
                    <Stars rating={r.rating} />
                    <span className="min-w-0 break-words font-medium text-navy-900">{r.productName} · {r.rating} out of 5</span>
                    <span className="text-xs text-graphite-700 sm:ml-auto">{REVIEW_LABEL[r.status]}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
