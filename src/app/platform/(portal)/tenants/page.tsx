import Link from "@/components/link";
import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { listPlatformTenants, TENANT_SORTS, type TenantListRow, type TenantSort } from "@/server/modules/platform-admin";
import { ButtonLink, Button, EmptyState, Input, PageHeader, Select, TableWrap, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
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

      <form method="get" action="/platform/tenants" role="search" className="mb-6 flex flex-col gap-3 rounded-[var(--radius-card)] bg-white p-4 shadow-e1 sm:flex-row sm:items-end">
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
        <div className="hue-sky">
          <p className="mb-3 px-1 text-[0.8125rem] text-graphite-700" data-testid="tenant-count">
            <span className="mr-1 text-xl font-bold tracking-[-0.03em] text-navy-900">{list.total}</span> {list.total === 1 ? "organization" : "organizations"}, page {list.page} of {list.totalPages}. AI cost is an estimate and
            uses each provider&apos;s own currency.
          </p>
          <ul className="stagger grid gap-3 md:hidden" data-testid="tenant-list-mobile">
            {list.rows.map((t) => (
              <li key={t.id}>
                <Link href={`/platform/tenants/${t.id}`} className="block rounded-[var(--radius-card)] bg-white p-4 shadow-e1 transition-transform duration-200 ease-spring active:scale-[0.98]">
                  <span className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-3"><Initial name={t.name} /><span className="min-w-0 break-words text-base font-bold leading-5 text-navy-900">{t.name}</span></span>
                    <StatusBadge meta={(tenantStatusMeta[t.status as keyof typeof tenantStatusMeta] ?? { label: t.status, tone: "neutral" })} />
                  </span>
                  <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-1.5 text-xs">
                    <Mini label="Members" value={t.members} />
                    <Mini label="Stores" value={t.stores} />
                    <Mini label="Products" value={t.products} />
                    <Mini label="Orders, 30 d" value={t.orders30d} />
                    <div className="col-span-2 min-w-0">
                      <dt className="text-graphite-600">AI use, 30 d</dt>
                      <dd className="break-words text-graphite-900">
                        <AiCell t={t} />
                      </dd>
                    </div>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
          <TableWrap className="hidden rounded-[var(--radius-card)] bg-white shadow-e2 md:block">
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
                      <Link href={`/platform/tenants/${t.id}`} className="group/org inline-flex min-h-11 items-center gap-3 font-semibold text-navy-900 hover:underline">
                        <Initial name={t.name} />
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
          <nav aria-label="Pagination" className="flex items-center justify-between gap-2 px-1 py-4">
            {list.page > 1 ? (
              <ButtonLink variant="secondary" size="sm" href={href(list.page - 1)} rel="prev">
                Previous
              </ButtonLink>
            ) : (
              <Button variant="secondary" size="sm" disabled>
                Previous
              </Button>
            )}
            <span className="text-xs text-graphite-600">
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
        </div>
      )}
    </>
  );
}

/** First letter in a hue tile: the same organization always gets the same colour. */
function Initial({ name }: { name: string }) {
  const hues = ["hue-coral", "hue-marigold", "hue-violet", "hue-green", "hue-pink", "hue-sky"];
  let n = 0;
  for (const c of name) n += c.codePointAt(0)!;
  return (
    <span aria-hidden="true" className={`${hues[n % hues.length]} flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-hue text-base font-bold text-navy-900 transition-transform duration-300 ease-spring group-hover/org:-rotate-6 group-hover/org:scale-110`}>
      {[...name][0]?.toUpperCase()}
    </span>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-graphite-600">{label}</dt>
      <dd className="tabular-nums text-graphite-900">{value}</dd>
    </div>
  );
}

function AiCell({ t }: { t: TenantListRow }) {
  if (t.aiUnits30d === 0 && t.aiCost30d.length === 0) return <span className="text-graphite-600">No AI use</span>;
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
      <span className="text-xs text-graphite-600">{t.aiUnits30d.toLocaleString("en-US")} tokens</span>
    </span>
  );
}
