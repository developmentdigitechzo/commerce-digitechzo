import { formatMinor } from "@/lib/money";
import { T } from "@/lib/dashboard-copy";
import type { PeriodTotals } from "@/server/modules/dashboard";

/**
 * Orders and order value for Today / 7 days / 30 days. One strip, every number defined in `definitions`.
 * Amounts are per currency; with no orders in a period the cell says so instead of showing money.
 */
export function PeriodStrip({ periods }: { periods: { label: string; totals: PeriodTotals; id: string }[] }) {
  return (
    <dl className="grid divide-y divide-graphite-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0" data-testid="period-strip">
      {periods.map(({ label, totals, id }) => (
        <div key={id} className="px-4 py-3" data-testid={`period-${id}`}>
          <dt className="text-xs font-medium text-graphite-500">{label}</dt>
          <dd className="mt-0.5">
            <span className="text-xl font-semibold tabular-nums text-navy-900" data-testid={`period-${id}-orders`}>
              {totals.orders}
            </span>
            <span className="ml-1.5 text-sm text-graphite-700">{totals.orders === 1 ? "order" : "orders"}</span>
            {totals.byCurrency === null ? null : totals.byCurrency.length === 0 ? (
              <span className="mt-1 block text-xs text-graphite-500">No sales in this period</span>
            ) : (
              <ul className="mt-1.5 space-y-1.5">
                {totals.byCurrency.map((c) => (
                  <li key={c.currency} className="text-sm text-graphite-900" data-testid={`period-${id}-${c.currency}`}>
                    <span className="font-medium tabular-nums">{formatMinor(c.valueMinor, c.currency)}</span>{" "}
                    <span className="text-graphite-500">{T.orderValue.toLowerCase()}</span>
                    <span className="block text-xs text-graphite-700">
                      {T.paid} {formatMinor(c.paidMinor, c.currency)}
                      {c.averageOrderMinor !== null && <> · {T.avgOrder.toLowerCase()} {formatMinor(c.averageOrderMinor, c.currency)}</>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
