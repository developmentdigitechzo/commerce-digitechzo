import { cx } from "@/components/ui";
import { formatDayKey } from "@/lib/format";

/**
 * Orders per day. Bars come only from real daily buckets; a day with no orders is a real zero and is
 * drawn as a small dot on the shelf. The text alternative is a table for screen readers, so no value is
 * conveyed by bar height alone.
 */
export function OrderBars({ points, label }: { points: { day: string; orders: number }[]; label: string }) {
  const max = Math.max(1, ...points.map((p) => p.orders));
  const total = points.reduce((s, p) => s + p.orders, 0);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  const week = points.length <= 7;
  return (
    <figure className="m-0">
      <div
        role="img"
        aria-label={`${label}: ${total} orders from ${formatDayKey(first.day)} to ${formatDayKey(last.day)}. Highest day ${max} orders. A table follows.`}
        className={cx("flex h-44 items-end border-b-4 border-hue", week ? "gap-2 sm:gap-4" : points.length <= 30 ? "gap-0.5 sm:gap-1.5" : "gap-px")}
        data-testid="order-bars"
      >
        {points.map((p, i) => {
          const today = i === points.length - 1;
          return (
            <div key={p.day} className="group/bar flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={`${formatDayKey(p.day)}: ${p.orders} ${p.orders === 1 ? "order" : "orders"}`}>
              {week && p.orders > 0 && <span className="tabular mb-1.5 animate-pop text-sm font-bold text-navy-900 [animation-delay:500ms]">{p.orders}</span>}
              {p.orders > 0 ? (
                <div
                  className={cx(
                    "w-full max-w-16 origin-bottom animate-grow transition-[filter] duration-200 group-hover/bar:brightness-90",
                    week ? "rounded-t-2xl" : "rounded-t-md",
                    today ? "bg-navy-900" : "bg-hue",
                  )}
                  style={{ height: `${Math.max(6, Math.round((p.orders / max) * (week ? 84 : 100)))}%`, animationDelay: `${Math.min(i * (week ? 60 : 14), 600)}ms` }}
                />
              ) : (
                <div className={cx("mb-1.5 rounded-full bg-hue opacity-40", week ? "h-2 w-2" : "h-1 w-1")} />
              )}
            </div>
          );
        })}
      </div>
      {week && (
        <div aria-hidden="true" className="mt-2 flex gap-2 sm:gap-4">
          {points.map((p, i) => (
            <span key={p.day} className={cx("tabular min-w-0 flex-1 whitespace-nowrap text-center text-xs", i === points.length - 1 ? "font-bold text-navy-900" : "text-graphite-600")}>
              {i === points.length - 1 ? "Today" : formatDayKey(p.day).split(" ")[0]}
            </span>
          ))}
        </div>
      )}
      <figcaption className="mt-2 flex justify-between text-xs tabular-nums text-graphite-700">
        <span>{formatDayKey(first.day)}</span>
        <span>Highest day: {max}</span>
        <span>{formatDayKey(last.day)}</span>
      </figcaption>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Orders</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.day}>
              <th scope="row">{formatDayKey(p.day)}</th>
              <td>{p.orders}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
