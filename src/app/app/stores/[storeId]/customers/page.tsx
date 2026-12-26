import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { listCustomers } from "@/server/modules/customers";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, EmptyState, PageHeader, buttonClass, cx } from "@/components/ui";
import { hueFor } from "@/components/commerce/look";
import { Face, Pager, SearchField, ViewSwitch } from "@/components/commerce/pieces";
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
  const table = one(sp.view) === "table";
  const href = (page: number, view: "table" | "" = table ? "table" : "") => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (view) p.set("view", view);
    if (page > 1) p.set("page", String(page));
    const qs = p.toString();
    return `/app/stores/${store.id}/customers${qs ? `?${qs}` : ""}`;
  };
  const badge = "rounded-full bg-graphite-100 px-2.5 py-0.5 text-xs font-medium text-graphite-700";
  return (
    <>
      <PageHeader breadcrumb={crumbs} title="Customers" description="People who ordered from this store or created a shopper account on it. Each store has its own separate customers." />
      <div className="hue-violet">
        <div className="mb-5 flex flex-wrap items-center gap-2.5">
          <form method="get" role="search" className="flex w-full min-w-0 items-center gap-2 md:max-w-xl md:flex-1">
            {table && <input type="hidden" name="view" value="table" />}
            <SearchField id="customer-q" label="Search customers" defaultValue={q} placeholder="Name, email or phone" />
            <button type="submit" className={buttonClass("primary", "min-h-12 rounded-full")}>Search</button>
          </form>
          {q && <Link href={`/app/stores/${store.id}/customers`} className={buttonClass("ghost", "rounded-full")}>Clear</Link>}
          {result.rows.length > 0 && <span className="ml-auto"><ViewSwitch table={table} cardsHref={href(result.page, "")} tableHref={href(result.page, "table")} /></span>}
        </div>
        {result.rows.length === 0 ? (
          <EmptyState title={q ? "No customers match" : "No customers yet"} body={q ? "Try another name, email or phone number." : "A customer appears here after a real order or a confirmed shopper account. Nothing is shown until then."} />
        ) : (
          <>
            <ul className={cx("stagger grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3", table && "md:hidden")} data-testid="customers-cards">
              {result.rows.map((c) => (
                <li key={c.id} className={cx(hueFor(c.name), "min-w-0")}>
                  <Link href={`/app/stores/${store.id}/customers/${c.id}`} className="group/face flex h-full items-center gap-3.5 overflow-hidden rounded-[var(--radius-card)] border border-graphite-200 bg-white p-3.5 shadow-e1 transition-[transform,box-shadow] duration-300 ease-spring hover:-translate-y-1 hover:shadow-e3 active:scale-[0.97]">
                    <Face name={c.name} className="h-16 w-16 transition-transform duration-300 ease-spring group-hover/face:-rotate-6 group-hover/face:scale-110" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-navy-900">{c.name}</span>
                      <span className="block truncate text-sm text-graphite-700">{c.email ?? c.phone ?? "No contact saved"}</span>
                      <span className="mt-1.5 flex flex-wrap gap-1">
                        <span className={badge}>{c.hasAccount ? "Has account" : "Guest"}</span>
                        <span className={badge}>{c.marketingConsent ? "Agreed to offers" : "No offers"}</span>
                      </span>
                    </span>
                    <span className="flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-hue-soft text-hue-ink">
                      <strong className="text-2xl font-extrabold leading-7 tabular">{c.orderCount}</strong>
                      <span className="text-[0.6875rem] font-medium">{c.orderCount === 1 ? "order" : "orders"}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {table && (
              <div className="hidden overflow-x-auto rounded-[var(--radius-card)] border border-graphite-200 bg-white shadow-e1 md:block">
                <table className="w-full text-left text-sm" data-testid="customers-table">
                  <thead className="bg-hue-soft text-xs text-hue-ink">
                    <tr>{["Customer", "Email", "Phone", "Orders", "Account", "Offers", "First seen"].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-graphite-200">
                    {result.rows.map((c) => (
                      <tr key={c.id} data-testid="customer-row" className="transition-colors duration-150 hover:bg-hue-soft/40">
                        <td className="max-w-[16rem] px-4 py-2.5">
                          <span className="flex items-center gap-3"><Face name={c.name} className="h-9 w-9" /><Link href={`/app/stores/${store.id}/customers/${c.id}`} className="truncate font-semibold text-hue-ink hover:underline">{c.name}</Link></span>
                        </td>
                        <td className="max-w-[16rem] truncate px-4 py-2.5 text-graphite-700">{c.email ?? "None"}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-graphite-700">{c.phone ?? "None"}</td>
                        <td className="px-4 py-2.5 font-bold tabular">{c.orderCount}</td>
                        <td className="px-4 py-2.5">{c.hasAccount ? "Yes" : "Guest"}</td>
                        <td className="px-4 py-2.5">{c.marketingConsent ? "Agreed" : "No"}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-graphite-700">{formatDateTime(c.createdAt, store.timezone)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager testId="customers-count" prev={result.page > 1 ? href(result.page - 1) : null} next={result.page < result.totalPages ? href(result.page + 1) : null}>
              {result.total} {result.total === 1 ? "customer" : "customers"} · page {result.page} of {result.totalPages}
            </Pager>
          </>
        )}
      </div>
    </>
  );
}
