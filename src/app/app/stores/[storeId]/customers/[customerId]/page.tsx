import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getCustomerDetail } from "@/server/modules/customers";
import { isDomainError } from "@/server/modules/errors";
import { Card, KeyValue, PageHeader, SectionTitle } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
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
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="flex flex-col gap-5">
          <Card>
            <div className="p-5">
              <SectionTitle>Orders</SectionTitle>
              <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                <KeyValue label="Orders placed"><span data-testid="customer-order-count">{d.orderCount}</span></KeyValue>
                <KeyValue label="Order value (cancelled orders left out)">
                  {d.totals === null ? (
                    "Your role does not show amounts"
                  ) : d.totals.length === 0 ? (
                    "No orders to add up"
                  ) : (
                    <span data-testid="customer-totals">{d.totals.map((t) => `${formatMinor(t.totalMinor, t.currency)} (${t.orders} ${t.orders === 1 ? "order" : "orders"})`).join(" · ")}</span>
                  )}
                </KeyValue>
              </dl>
              {d.recentOrders.length === 0 ? (
                <p className="mt-4 text-sm text-graphite-700">This customer has not placed an order yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-graphite-200 border-t border-graphite-200" data-testid="customer-orders">
                  {d.recentOrders.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                      <span>
                        {can(ctx.role, "orders.read") ? (
                          <Link href={`/app/stores/${store.id}/orders/${o.id}`} className="inline-flex min-h-11 items-center font-medium text-accent-700 hover:underline md:min-h-0">#{o.orderNumber}</Link>
                        ) : (
                          <span className="font-medium">#{o.orderNumber}</span>
                        )}
                        <span className="ml-2 text-graphite-500">{formatDateTime(o.placedAt, store.timezone)}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge meta={orderStatusMeta[o.status]} />
                        <StatusBadge meta={paymentStatusMeta[o.paymentStatus]} />
                        {d.totals !== null && <span className="tabular-nums font-medium">{formatMinor(o.totalMinor, o.currency)}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {d.orderCount > d.recentOrders.length && <p className="mt-2 text-xs text-graphite-500">Showing the {d.recentOrders.length} most recent orders.</p>}
            </div>
          </Card>
          <Card>
            <div className="p-5">
              <SectionTitle>Reviews</SectionTitle>
              {d.reviews.length === 0 ? (
                <p className="mt-3 text-sm text-graphite-700">No reviews from this customer.</p>
              ) : (
                <ul className="mt-3 divide-y divide-graphite-200" data-testid="customer-reviews">
                  {d.reviews.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                      <span className="min-w-0 break-words">{r.productName} · {r.rating} out of 5</span>
                      <span className="text-graphite-700">{REVIEW_LABEL[r.status]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
        <Card>
          <div className="p-5">
            <SectionTitle>Contact</SectionTitle>
            <dl className="mt-3 flex flex-col gap-3">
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
        </Card>
      </div>
    </>
  );
}
