import { cx } from "@/components/ui";
import { formatMinor } from "@/lib/money";
import { T } from "@/lib/dashboard-copy";
import type { PeriodTotals } from "@/server/modules/dashboard";

/**
 * Orders and order value for Today / 7 days / 30 days: today is the big board, the others sit beside it.
 * Amounts are per currency; with no orders in a period the tile says so instead of showing money.
 */
export function PeriodStrip({ periods }: { periods: { label: string; totals: PeriodTotals; id: string }[] }) {
  return (
    <dl className="stagger grid grid-cols-2 gap-3 lg:grid-cols-[1.35fr_1fr_1fr] lg:gap-4" data-testid="period-strip">
      {periods.map(({ label, totals, id }, i) => {
        const lead = i === 0;
        return (
          <div
            key={id}
            className={cx(
              "relative min-w-0 overflow-hidden rounded-[var(--radius-card)] p-4 transition-transform duration-300 ease-spring hover:-translate-y-1 sm:p-5",
              lead ? "col-span-2 bg-navy-900 text-white lg:col-span-1" : cx(i === 1 ? "hue-marigold" : "hue-violet", "bg-hue-soft text-navy-900"),
            )}
            data-testid={`period-${id}`}
          >
            <span aria-hidden="true" className={cx("absolute -bottom-10 -right-10 h-32 w-32 rounded-full", lead ? "bg-accent-700" : "bg-hue opacity-20")} />
            <dt className={cx("relative text-[0.8125rem] font-semibold", lead ? "text-accent-100" : "text-hue-ink")}>{label}</dt>
            <dd className="relative">
              <span className={cx("tabular font-bold tracking-[-0.05em]", lead ? "text-[4rem] leading-none sm:text-[4.75rem]" : "text-[2.5rem] leading-none sm:text-[3.25rem]")} data-testid={`period-${id}-orders`}>
                {totals.orders}
              </span>
              <span className={cx("ml-2 text-sm font-semibold", lead ? "text-white/85" : "text-graphite-700")}>{totals.orders === 1 ? "order" : "orders"}</span>
              {totals.byCurrency === null ? null : totals.byCurrency.length === 0 ? (
                <span className={cx("mt-2 block text-[0.8125rem]", lead ? "text-white/80" : "text-graphite-700")}>No sales in this period</span>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {totals.byCurrency.map((c) => (
                    <li key={c.currency} data-testid={`period-${id}-${c.currency}`}>
                      <span className={cx("tabular break-words font-bold", lead ? "text-xl" : "text-base")}>{formatMinor(c.valueMinor, c.currency)}</span>{" "}
                      <span className={cx("text-[0.8125rem]", lead ? "text-white/80" : "text-graphite-700")}>{T.orderValue.toLowerCase()}</span>
                      <span className={cx("mt-0.5 block text-xs leading-5", lead ? "text-white/80" : "text-graphite-700")}>
                        {T.paid} {formatMinor(c.paidMinor, c.currency)}
                        {c.averageOrderMinor !== null && <> · {T.avgOrder.toLowerCase()} {formatMinor(c.averageOrderMinor, c.currency)}</>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
