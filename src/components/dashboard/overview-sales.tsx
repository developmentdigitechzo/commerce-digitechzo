import Link from "next/link";
import type { TenantOverview } from "@/server/modules/dashboard";
import { Card, SectionTitle } from "@/components/ui";
import { formatMinor } from "@/lib/money";
import { formatRelative } from "@/lib/format";
import { T } from "@/lib/dashboard-copy";

/** Cross-store sales summary for /app. Native stores show orders; connected stores show last event only. */
export function OverviewSales({ o }: { o: TenantOverview }) {
  const nativeShown = o.stores.filter((s) => s.ordersAvailable);
  const hasOrders = o.rangeOrders > 0;
  return (
    <Card className="mb-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="analytics">Sales, {T.rangeLabel(o.range).toLowerCase()}</SectionTitle>
        <span className="text-xs text-graphite-500">Each store counts days in its own time zone</span>
      </div>
      {nativeShown.length === 0 ? (
        <p className="px-4 py-4 text-sm text-graphite-700" data-testid="overview-no-native">
          Sales appear here once you have a DigiTechzo store. Connected websites show their event activity on their own dashboard.
        </p>
      ) : !hasOrders ? (
        <p className="px-4 py-4 text-sm text-graphite-700" data-testid="overview-no-orders">
          {T.noDataYet}. No orders in this range yet. Numbers come only from saved orders.
        </p>
      ) : (
        <div className="px-4 py-3" data-testid="overview-totals">
          <div className="text-xl font-semibold tabular-nums text-navy-900" data-testid="overview-orders">
            {o.rangeOrders} <span className="text-sm font-normal text-graphite-700">{o.rangeOrders === 1 ? "order" : "orders"}</span>
          </div>
          {o.rangeByCurrency && (
            <ul className="mt-1.5 space-y-1">
              {o.rangeByCurrency.map((c) => (
                <li key={c.currency} className="text-sm" data-testid={`overview-${c.currency}`}>
                  <span className="font-medium tabular-nums">{formatMinor(c.valueMinor, c.currency)}</span>{" "}
                  <span className="text-graphite-500">order value · {T.paid.toLowerCase()} {formatMinor(c.paidMinor, c.currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ul className="divide-y divide-graphite-200 border-t border-graphite-200" data-testid="overview-stores">
        {o.stores.map((s) => (
          <li key={s.store.id}>
            <Link href={`/app/stores/${s.store.id}/dashboard?range=${o.range}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-graphite-50">
              <span className="min-w-0">
                <span className="block truncate font-medium text-navy-900">{s.store.name}</span>
                <span className="block text-xs text-graphite-500">
                  {s.ordersAvailable
                    ? `${s.today?.orders ?? 0} today · ${s.range?.orders ?? 0} in range`
                    : s.lastEventAt
                      ? `Last event ${formatRelative(s.lastEventAt, o.now)}`
                      : "No events yet"}
                </span>
              </span>
              <span className="shrink-0 font-medium text-accent-700">Dashboard</span>
            </Link>
          </li>
        ))}
      </ul>
      {o.truncated && <p className="border-t border-graphite-200 px-4 py-2 text-xs text-graphite-500">Showing the first {o.stores.length} of {o.totalStores} stores.</p>}
    </Card>
  );
}
