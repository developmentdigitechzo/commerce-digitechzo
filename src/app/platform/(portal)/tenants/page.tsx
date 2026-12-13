import Link from "next/link";
import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { listPlatformTenants, TENANT_SORTS, type TenantListRow, type TenantSort } from "@/server/modules/platform-admin";
import { ButtonLink, Button, Card, EmptyState, Input, PageHeader, Select, TableWrap, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { formatMicros, tenantStatusMeta } from "@/lib/platform-format";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Organizations" };

const SORT_LABEL: Record<TenantSort, string> = {
  created: "Newest first",
  name: "Name A to Z",
  orders: "Most orders (30 days)",
  ai: "Most AI use (30 days)",
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function TenantsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requirePlatformAdmin();
  const sp = await searchParams;
  const q = (first(sp.q) ?? "").slice(0, 100);
  const sortParam = first(sp.sort) ?? "";
  const sort = (TENANT_SORTS as readonly string[]).includes(sortParam) ? (sortParam as TenantSort) : "created";
  const list = await listPlatformTenants(await getDb(), admin, { q, sort, page: Number(first(sp.page) ?? 1) });

  const href = (page: number) => {
    const p = new URLSearchParams();
    if (list.q) p.set("q", list.q);
    if (list.sort !== "created") p.set("sort", list.sort);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return `/platform/tenants${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Organizations" />

      <form method="get" action="/platform/tenants" role="search" className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="q" className="mb-1.5 block text-sm font-medium text-graphite-900">
            Search by organization name
          </label>
          <Input name="q" type="search" defaultValue={list.q} maxLength={100} />
        </div>
        <div className="sm:w-56">
          <label htmlFor="sort" className="mb-1.5 block text-sm font-medium text-graphite-900">
            Sort
          </label>
          <Select name="sort" defaultValue={list.sort}>
            {TENANT_SORTS.map((s) => (
              <option key={s} value={s}>
                {SORT_LABEL[s]}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </form>

      {list.rows.length === 0 ? (
        <EmptyState
          icon="stores"
          title={list.q ? "No organization matches that name" : list.total > 0 ? "No organizations on this page" : "No organizations yet"}
          body={list.q ? undefined : list.total > 0 ? undefined : "Organizations appear here after someone signs up."}
          action={
            list.q || list.page > 1 ? (
              <ButtonLink variant="secondary" href="/platform/tenants">
                Clear search
              </ButtonLink>
            ) : undefined
          }
        />
      ) : (
        <Card>
          <p className="border-b border-graphite-200 px-4 py-2.5 text-xs text-graphite-500" data-testid="tenant-count">
            {list.total} {list.total === 1 ? "organization" : "organizations"}, page {list.page} of {list.totalPages}. AI cost is an estimate and
            uses each provider&apos;s own currency.
          </p>
          <ul className="divide-y divide-graphite-200 md:hidden" data-testid="tenant-list-mobile">
            {list.rows.map((t) => (
              <li key={t.id}>
                <Link href={`/platform/tenants/${t.id}`} className="block px-4 py-3 hover:bg-graphite-50">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words text-sm font-medium text-navy-900">{t.name}</span>
                    <StatusBadge meta={(tenantStatusMeta[t.status as keyof typeof tenantStatusMeta] ?? { label: t.status, tone: "neutral" })} />
                  </span>
                  <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1.5 text-xs">
                    <Mini label="Members" value={t.members} />
                    <Mini label="Stores" value={t.stores} />
                    <Mini label="Products" value={t.products} />
                    <Mini label="Orders, 30 d" value={t.orders30d} />
                    <div className="col-span-2 min-w-0">
                      <dt className="text-graphite-500">AI use, 30 d</dt>
                      <dd className="break-words text-graphite-900">
                        <AiCell t={t} />
                      </dd>
                    </div>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
          <TableWrap className="hidden md:block">
            <table className={tableClass}>
              <thead className={theadClass}>
                <tr>
                  <th scope="col" className={thClass}>Organization</th>
                  <th scope="col" className={thClass}>Created</th>
                  <th scope="col" className={`${thClass} text-right`}>Members</th>
                  <th scope="col" className={`${thClass} text-right`}>Stores</th>
                  <th scope="col" className={`${thClass} text-right`}>Products</th>
                  <th scope="col" className={`${thClass} text-right`}>Orders, 30 d</th>
                  <th scope="col" className={thClass}>AI use, 30 d</th>
                  <th scope="col" className={thClass}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-graphite-200">
                {list.rows.map((t) => (
                  <tr key={t.id} className="hover:bg-graphite-50">
                    <td className={tdClass}>
                      <Link href={`/platform/tenants/${t.id}`} className="font-medium text-navy-900 hover:underline">
                        {t.name}
                      </Link>
                    </td>
                    <td className={`${tdClass} whitespace-nowrap text-graphite-700`}>{formatDateTime(t.createdAt)}</td>
                    <td className={`${tdClass} text-right tabular-nums`}>{t.members}</td>
                    <td className={`${tdClass} text-right tabular-nums`}>{t.stores}</td>
                    <td className={`${tdClass} text-right tabular-nums`}>{t.products}</td>
                    <td className={`${tdClass} text-right tabular-nums`}>{t.orders30d}</td>
                    <td className={tdClass}>
                      <AiCell t={t} />
                    </td>
                    <td className={tdClass}>
                      <StatusBadge meta={(tenantStatusMeta[t.status as keyof typeof tenantStatusMeta] ?? { label: t.status, tone: "neutral" })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <nav aria-label="Pagination" className="flex items-center justify-between gap-2 border-t border-graphite-200 px-4 py-3">
            {list.page > 1 ? (
              <ButtonLink variant="secondary" size="sm" href={href(list.page - 1)} rel="prev">
                Previous
              </ButtonLink>
            ) : (
              <Button variant="secondary" size="sm" disabled>
                Previous
              </Button>
            )}
            <span className="text-xs text-graphite-500">
              Page {list.page} of {list.totalPages}
            </span>
            {list.page < list.totalPages ? (
              <ButtonLink variant="secondary" size="sm" href={href(list.page + 1)} rel="next">
                Next
              </ButtonLink>
            ) : (
              <Button variant="secondary" size="sm" disabled>
                Next
              </Button>
            )}
          </nav>
        </Card>
      )}
    </>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-graphite-500">{label}</dt>
      <dd className="tabular-nums text-graphite-900">{value}</dd>
    </div>
  );
}

function AiCell({ t }: { t: TenantListRow }) {
  if (t.aiUnits30d === 0 && t.aiCost30d.length === 0) return <span className="text-graphite-500">No AI use</span>;
  return (
    <span className="flex flex-col">
      {t.aiCost30d.length === 0 ? (
        <span className="text-graphite-700">Cost not priced</span>
      ) : (
        t.aiCost30d.map((c) => (
          <span key={c.currency} className="tabular-nums">
            {formatMicros(c.currency, c.micros)}
          </span>
        ))
      )}
      <span className="text-xs text-graphite-500">{t.aiUnits30d.toLocaleString("en-US")} tokens</span>
    </span>
  );
}
