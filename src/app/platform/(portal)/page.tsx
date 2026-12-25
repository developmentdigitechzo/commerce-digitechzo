import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { getPlatformOverview, listPlatformActivity } from "@/server/modules/platform-admin";
import { platformCan } from "@/server/platform/permissions";
import { PageHeader, StatGroup, StatTile, cx } from "@/components/ui";
import { ActionLog, Board, Nothing, Row, StatusStrip, statusSwatch } from "../parts/board";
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

      <div className="grid gap-4 lg:grid-cols-3">
        <StatGroup className="lg:col-span-3 max-sm:[&>*:last-child]:col-span-2">
          {[
            ["Organizations", o.tenants, "stores"] as const,
            ["Orders, last 7 days", o.orders.last7Days, "orders"] as const,
            ["Orders, last 30 days", o.orders.last30Days, "analytics"] as const,
          ].map(([label, value, icon]) => (
            <StatTile key={label} label={label} icon={icon} value={<span data-testid={`kpi-${label.toLowerCase().replace(/\W+/g, "-")}`}>{value}</span>} />
          ))}
        </StatGroup>

        <Board hue="violet" icon="stores" title="Stores by status" className="lg:col-span-2">
          {totalStores === 0 ? (
            <Nothing>No stores yet. Stores appear here as organizations create or connect them.</Nothing>
          ) : (
            <>
              <StatusStrip parts={known.map((s) => ({ status: s, count: counts.get(s) ?? 0 }))} />
              <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
                {known.map((s) => (
                  <li key={s} className="flex items-center gap-2.5">
                    <span aria-hidden="true" className={cx("h-8 w-2 shrink-0 rounded-full", statusSwatch(s))} />
                    <span className="flex min-w-0 flex-col-reverse">
                      <span className="text-[0.8125rem] leading-4 text-graphite-700">{storeStatusMeta[s].label}</span>
                      <span className="text-xl font-bold leading-6 tracking-[-0.03em] text-navy-900 tabular">{counts.get(s) ?? 0}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Board>

        <Board hue="green" icon="automations" title="Background work and health" className="lg:row-span-2">
          <dl>
            <Row label="Database">
              <span className={o.database === "ok" ? "text-success-700" : "text-danger-700"}>
                <span aria-hidden="true" className={cx("mr-2 inline-block h-2.5 w-2.5 rounded-full", o.database === "ok" ? "bg-success-700" : "bg-danger-600")} />
                <span data-testid="db-status">{o.database === "ok" ? "OK" : "Unreachable"}</span>
              </span>
            </Row>
            <Row label="Waiting jobs">{o.queue.available ? <span data-testid="queue-depth">{o.queue.depth}</span> : "Not available"}</Row>
            <Row label="Oldest waiting job">
              {!o.queue.available ? "Not available" : o.queue.oldestQueuedAgeSeconds === null ? "Nothing is waiting" : formatAge(o.queue.oldestQueuedAgeSeconds)}
            </Row>
            {RESOURCES.map(([k, label]) => (
              <Row key={k} label={label}>
                <span className="font-normal text-graphite-600" data-testid={`resource-${k}`}>Not measured on this host</span>
              </Row>
            ))}
          </dl>
        </Board>

        {activity && (
          <Board hue="sky" icon="team" title="Platform activity" className="lg:col-span-2">
            {activity.length === 0 ? (
              <Nothing>No platform activity yet</Nothing>
            ) : (
              <ActionLog testid="platform-activity" rows={activity.map((a) => ({ action: a.action, meta: `${a.by ? `${a.by} · ` : ""}${formatDateTime(a.at)}` }))} />
            )}
          </Board>
        )}
      </div>
    </>
  );
}
