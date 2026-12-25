import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { listCustomers } from "@/server/modules/customers";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, Card, EmptyState, PageHeader, TableWrap, buttonClass, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Customers" };

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { storeId } = await params;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Customers" }];
  const back = <ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>;
  if (store.mode !== "native") {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Customers" />
        <EmptyState title="Customers of a connected store live on its own platform" body="DigiTechzo only keeps customers of stores created here. Customer import from connected stores is not available yet." action={back} />
      </>
    );
  }
  if (!can(ctx.role, "customers.read")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Customers" />
        <EmptyState title="You do not have access to customers" body="Ask your workspace owner or an admin to change your role." action={back} />
      </>
    );
  }
  const q = one(sp.q).trim().slice(0, 100);
  const result = await listCustomers(db, ctx, store.id, { q, page: Number.parseInt(one(sp.page), 10) || 1 });
  const href = (page: number) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (page > 1) p.set("page", String(page));
    const qs = p.toString();
    return `/app/stores/${store.id}/customers${qs ? `?${qs}` : ""}`;
  };
  const badge = "rounded border border-graphite-300 bg-graphite-50 px-1.5 py-0.5 text-xs text-graphite-700";
  return (
    <>
      <PageHeader breadcrumb={crumbs} title="Customers" description="People who ordered from this store or created a shopper account on it. Each store has its own separate customers." />
      <form method="get" role="search" className="mb-4 flex flex-wrap gap-2">
        <label htmlFor="customer-q" className="sr-only">Search customers</label>
        <input id="customer-q" name="q" defaultValue={q} maxLength={100} placeholder="Name, email or phone" className="min-h-11 w-full max-w-sm rounded-md border border-graphite-400 bg-white px-3 text-base md:min-h-10 md:text-sm" />
        <button type="submit" className={buttonClass("secondary")}>Search</button>
        {q && <Link href={`/app/stores/${store.id}/customers`} className={buttonClass("secondary")}>Clear</Link>}
      </form>
      {result.rows.length === 0 ? (
        <EmptyState title={q ? "No customers match" : "No customers yet"} body={q ? "Try another name, email or phone number." : "A customer appears here after a real order or a confirmed shopper account. Nothing is shown until then."} />
      ) : (
        <Card>
          <ul className="divide-y divide-graphite-200 md:hidden" data-testid="customers-cards">
            {result.rows.map((c) => (
              <li key={c.id}>
                <Link href={`/app/stores/${store.id}/customers/${c.id}`} className="block px-4 py-3 hover:bg-graphite-50">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-medium text-graphite-900">{c.name}</span>
                    <span className="shrink-0 text-sm tabular-nums text-graphite-700">{c.orderCount} {c.orderCount === 1 ? "order" : "orders"}</span>
                  </div>
                  <div className="mt-0.5 truncate text-sm text-graphite-700">{c.email ?? c.phone ?? "No contact saved"}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {c.hasAccount && <span className={badge}>Has account</span>}
                    <span className={badge}>{c.marketingConsent ? "Agreed to offers" : "No offers"}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <TableWrap className="hidden md:block">
            <table className={tableClass} data-testid="customers-table">
              <thead className={theadClass}>
                <tr>
                  <th scope="col" className={thClass}>Customer</th>
                  <th scope="col" className={thClass}>Email</th>
                  <th scope="col" className={thClass}>Phone</th>
                  <th scope="col" className={thClass}>Orders</th>
                  <th scope="col" className={thClass}>Account</th>
                  <th scope="col" className={thClass}>Offers</th>
                  <th scope="col" className={thClass}>First seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-graphite-200">
                {result.rows.map((c) => (
                  <tr key={c.id} data-testid="customer-row">
                    <td className={`${tdClass} max-w-[14rem] truncate`}>
                      <Link href={`/app/stores/${store.id}/customers/${c.id}`} className="font-medium text-accent-700 hover:underline">{c.name}</Link>
                    </td>
                    <td className={`${tdClass} max-w-[16rem] truncate text-graphite-700`}>{c.email ?? "None"}</td>
                    <td className={`${tdClass} whitespace-nowrap text-graphite-700`}>{c.phone ?? "None"}</td>
                    <td className={`${tdClass} tabular-nums`}>{c.orderCount}</td>
                    <td className={tdClass}>{c.hasAccount ? "Yes" : "Guest"}</td>
                    <td className={tdClass}>{c.marketingConsent ? "Agreed" : "No"}</td>
                    <td className={`${tdClass} whitespace-nowrap text-graphite-700`}>{formatDateTime(c.createdAt, store.timezone)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-graphite-200 px-4 py-3 text-sm">
            <span className="text-graphite-700" data-testid="customers-count">
              {result.total} {result.total === 1 ? "customer" : "customers"} · page {result.page} of {result.totalPages}
            </span>
            <div className="flex gap-2">
              {result.page > 1 ? <Link href={href(result.page - 1)} className={buttonClass("secondary", undefined, "sm")}>Previous</Link> : null}
              {result.page < result.totalPages ? <Link href={href(result.page + 1)} className={buttonClass("secondary", undefined, "sm")}>Next</Link> : null}
            </div>
          </div>
        </Card>
      )}
    </>
  );
}
