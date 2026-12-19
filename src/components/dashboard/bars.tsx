import { formatDayKey } from "@/lib/format";

/**
 * Orders per day. Bars come only from real daily buckets; a day with no orders is a real zero and is
 * drawn as a thin baseline. The text alternative is a table for screen readers, so no value is
 * conveyed by bar height alone.
 */
export function OrderBars({ points, label }: { points: { day: string; orders: number }[]; label: string }) {
  const max = Math.max(1, ...points.map((p) => p.orders));
  const total = points.reduce((s, p) => s + p.orders, 0);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  return (
    <figure className="m-0">
      <div
        role="img"
        aria-label={`${label}: ${total} orders from ${formatDayKey(first.day)} to ${formatDayKey(last.day)}. Highest day ${max} orders. A table follows.`}
        className="flex h-28 items-end gap-px border-b border-graphite-200"
        data-testid="order-bars"
      >
        {points.map((p) => (
          <div key={p.day} className="flex h-full min-w-0 flex-1 items-end" title={`${formatDayKey(p.day)}: ${p.orders} ${p.orders === 1 ? "order" : "orders"}`}>
            <div
              className={p.orders > 0 ? "w-full rounded-t-sm bg-accent-600" : "w-full bg-graphite-200"}
              style={{ height: p.orders > 0 ? `${Math.max(4, Math.round((p.orders / max) * 100))}%` : "1px" }}
            />
          </div>
        ))}
      </div>
      <figcaption className="mt-1.5 flex justify-between text-xs tabular-nums text-graphite-500">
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
