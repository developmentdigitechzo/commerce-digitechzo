import type { Metadata } from "next";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { AUDIT_PAGE_SIZE, listAuditLog, type AuditPage } from "@/server/modules/audit-log";
import { can } from "@/server/tenancy/permissions";
import { Alert, ButtonLink, Card, DataTable, EmptyState, PageHeader, Select, Input, type DataColumn } from "@/components/ui";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? "").slice(0, 200);

export default async function ActivityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { ctx } = await requireContext();
  if (!can(ctx.role, "audit.read")) {
    return (
      <>
        <PageHeader title="Activity" />
        <Alert tone="info" title="Only owners and admins can see activity">
          Ask a workspace owner or admin if you need to know who changed something.
        </Alert>
      </>
    );
  }
  const filters = { storeId: one(sp.store), actor: one(sp.actor), actionPrefix: one(sp.action), from: one(sp.from), to: one(sp.to) };
  const db = await getDb();
  let page: AuditPage;
  let error: string | null = null;
  try {
    page = await listAuditLog(db, ctx, { ...filters, cursor: one(sp.cursor) || null });
  } catch (e) {
    if (!isDomainError(e) || e.code !== "validation") throw e;
    error = e.message;
    page = await listAuditLog(db, ctx, {});
  }
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ store: page.filters.storeId ?? "", actor: page.filters.actor ?? "", action: page.filters.actionPrefix, from: page.filters.from ?? "", to: page.filters.to ?? "", ...extra })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const filtered = Boolean(page.filters.storeId || page.filters.actor || page.filters.actionPrefix || page.filters.from || page.filters.to);
  const cols: DataColumn<AuditPage["rows"][number]>[] = [
    { key: "what", header: "What happened", mobile: "title", cell: (r) => (r.known ? r.text : <span className="font-mono text-xs">{r.text}</span>) },
    { key: "who", header: "Who", cell: (r) => r.actorLabel },
    { key: "store", header: "Store", cell: (r) => r.storeName ?? "Whole workspace" },
    { key: "when", header: "When (UTC)", mobile: "end", cell: (r) => formatDateTime(r.at) },
  ];
  const field = "flex min-w-0 flex-col gap-1 text-sm font-medium text-graphite-900";

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Workspace", href: "/app" }, { label: "Activity" }]}
        title="Activity"
        description="Who changed what in this workspace, newest first. Passwords, keys and customer details are never shown here."
      />
      {error && (
        <div className="mb-4">
          <Alert tone="warning" title="Those filters were not used">
            {error}
          </Alert>
        </div>
      )}
      <Card className="mb-5">
        <form method="get" className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5" aria-label="Filter activity">
          <label className={field}>
            Store
            <Select name="store" defaultValue={page.filters.storeId ?? ""}>
              <option value="">All stores</option>
              {page.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </label>
          <label className={field}>
            Person
            <Select name="actor" defaultValue={page.filters.actor ?? ""}>
              <option value="">Everyone</option>
              {page.actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
              <option value="system">DigiTechzo system</option>
              <option value="api_key">Website connection</option>
            </Select>
          </label>
          <label className={field}>
            Action starts with
            <Input name="action" defaultValue={page.filters.actionPrefix} placeholder="order. or product." maxLength={40} autoComplete="off" />
          </label>
          <label className={field}>
            From (UTC date)
            <Input name="from" type="date" defaultValue={page.filters.from ?? ""} />
          </label>
          <label className={field}>
            To (UTC date)
            <Input name="to" type="date" defaultValue={page.filters.to ?? ""} />
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-5">
            <button type="submit" className="inline-flex min-h-11 items-center rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800 md:min-h-10">
              Apply filters
            </button>
            {filtered && (
              <ButtonLink href="/app/settings/activity" variant="ghost">
                Clear filters
              </ButtonLink>
            )}
          </div>
        </form>
      </Card>
      <Card>
        <DataTable
          testId="activity-table"
          caption="Workspace activity"
          columns={cols}
          rows={page.rows}
          rowKey={(r) => r.id}
          empty={
            <div className="p-4">
              <EmptyState title={filtered ? "Nothing matches these filters" : "No activity yet"} body={filtered ? "Try fewer filters or a wider date range." : "Changes made in this workspace will appear here."} />
            </div>
          }
        />
      </Card>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-graphite-600">
        <span>
          Showing up to {AUDIT_PAGE_SIZE} per page{sp.cursor ? "" : ", newest first"}.
        </span>
        <span className="flex gap-2">
          {sp.cursor ? (
            <ButtonLink href={`/app/settings/activity${qs({})}`} variant="secondary">
              Back to newest
            </ButtonLink>
          ) : null}
          {page.nextCursor ? (
            <ButtonLink href={`/app/settings/activity${qs({ cursor: page.nextCursor })}`} variant="secondary" data-testid="older">
              Older activity
            </ButtonLink>
          ) : null}
        </span>
      </div>
    </>
  );
}
