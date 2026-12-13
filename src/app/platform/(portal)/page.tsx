import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { getPlatformOverview, listPlatformActivity } from "@/server/modules/platform-admin";
import { platformCan } from "@/server/platform/permissions";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { storeStatusMeta } from "@/lib/status";
import { formatAge } from "@/lib/platform-format";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Overview" };

const RESOURCES = [
  ["cpu", "CPU"],
  ["memory", "Memory"],
  ["disk", "Disk"],
  ["bandwidth", "Bandwidth"],
] as const;

export default async function PlatformOverviewPage() {
  const admin = await requirePlatformAdmin();
  const db = await getDb();
  const o = await getPlatformOverview(db, admin);
  const activity = platformCan(admin.role, "platform.audit.read") ? await listPlatformActivity(db, admin) : null;
  const known = Object.keys(storeStatusMeta) as (keyof typeof storeStatusMeta)[];
  const counts = new Map(o.storesByStatus.map((s) => [s.status, s.count]));
  const totalStores = o.storesByStatus.reduce((a, b) => a + b.count, 0);

  return (
    <>
      <PageHeader title="Platform overview" />

      <Card className="mb-5">
        <dl className="grid grid-cols-3 divide-x divide-graphite-200 text-center sm:text-left">
          {[
            ["Organizations", o.tenants],
            ["Orders, last 7 days", o.orders.last7Days],
            ["Orders, last 30 days", o.orders.last30Days],
          ].map(([label, value]) => (
            <div key={label} className="px-3 py-3 sm:px-4">
              <dt className="text-xs text-graphite-500">{label}</dt>
              <dd className="mt-0.5 text-xl font-semibold tabular-nums text-navy-900" data-testid={`kpi-${String(label).toLowerCase().replace(/\W+/g, "-")}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="stores">Stores by status</SectionTitle>
          </div>
          {totalStores === 0 ? (
            <div className="p-4">
              <EmptyState title="No stores yet" body="Stores appear here as organizations create or connect them." />
            </div>
          ) : (
            <ul className="divide-y divide-graphite-200">
              {known.map((s) => (
                <li key={s} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 text-sm">
                  <StatusBadge meta={storeStatusMeta[s]} />
                  <span className="font-medium tabular-nums text-graphite-900">{counts.get(s) ?? 0}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="automations">Background work and health</SectionTitle>
          </div>
          <dl className="divide-y divide-graphite-200 text-sm">
            <Row label="Database">
              <span className={o.database === "ok" ? "font-medium text-success-700" : "font-medium text-danger-700"} data-testid="db-status">
                {o.database === "ok" ? "OK" : "Unreachable"}
              </span>
            </Row>
            <Row label="Waiting jobs">{o.queue.available ? <span className="tabular-nums" data-testid="queue-depth">{o.queue.depth}</span> : "Not available"}</Row>
            <Row label="Oldest waiting job">
              {!o.queue.available ? "Not available" : o.queue.oldestQueuedAgeSeconds === null ? "Nothing is waiting" : formatAge(o.queue.oldestQueuedAgeSeconds)}
            </Row>
            {RESOURCES.map(([k, label]) => (
              <Row key={k} label={label}>
                <span className="text-graphite-500" data-testid={`resource-${k}`}>Not measured on this host</span>
              </Row>
            ))}
          </dl>
        </Card>
      </div>

      {activity && (
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="team">Platform activity</SectionTitle>
          </div>
          {activity.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No platform activity yet" />
            </div>
          ) : (
            <ul className="divide-y divide-graphite-200" data-testid="platform-activity">
              {activity.map((a, i) => (
                <li key={i} className="flex flex-col gap-0.5 px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <span className="min-w-0 break-words font-mono text-xs text-graphite-900">{a.action}</span>
                  <span className="text-xs text-graphite-500">
                    {a.by ? `${a.by} · ` : ""}
                    {formatDateTime(a.at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
      <dt className="text-graphite-700">{label}</dt>
      <dd className="text-right text-graphite-900">{children}</dd>
    </div>
  );
}
