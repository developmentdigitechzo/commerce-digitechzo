import type { ReportTable } from "@/server/modules/reports";
import { RankBars } from "@/components/living/pieces";
import { formatDayKey } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import type { Hue } from "@/lib/page-look";

const MAX_ROWS = 8;
const HUES: Hue[] = ["coral", "marigold", "violet", "sky", "green", "pink", "teal"];

/** Which column the picture shows. Money is only compared when every row uses one currency. */
const MEASURE: Partial<Record<ReportTable["key"], { money?: string; count: string }>> = {
  sales: { money: "value", count: "orders" },
  status: { count: "orders" },
  products_revenue: { money: "sales", count: "units" },
  products_units: { count: "units" },
  payments: { money: "value", count: "orders" },
  coupons: { count: "orders" },
  refunds: { money: "amount", count: "refunds" },
  customers: { count: "customers" },
};

/** The report's own rows as bars (the table below has every number). Time reports show the newest days. */
export function ReportChart({ table }: { table: ReportTable }) {
  const m = MEASURE[table.key];
  if (!m || table.rows.length === 0) return null;
  const currencies = new Set(table.rows.map((r) => r.currency ?? ""));
  const key = m.money && currencies.size === 1 ? m.money : m.count;
  const isMoney = key === m.money;
  const first = table.columns[0]!;
  const byDay = first.key === "day";
  const rows = byDay ? table.rows.slice(-MAX_ROWS) : table.rows.slice(0, MAX_ROWS);
  const header = table.columns.find((c) => c.key === key)?.header ?? "";
  return (
    <div className="px-5 pb-5 pt-1">
      <p className="mb-3 text-[0.8125rem] font-semibold text-graphite-600">
        {header}
        {table.rows.length > rows.length && (byDay ? `, latest ${rows.length} days with entries` : `, first ${rows.length}`)}
      </p>
      <RankBars
        rows={rows.map((r, i) => {
          const name = String(r[first.key] ?? "");
          const v = Number(r[key] ?? 0);
          return {
            key: `${i}-${name}`,
            label: `${byDay ? formatDayKey(name) : name}${table.key === "refunds" ? ` · ${r.status}` : ""}${currencies.size > 1 && r.currency ? ` (${r.currency})` : ""}`,
            value: v,
            text: isMoney ? formatMinor(v, r.currency ?? "USD") : v.toLocaleString("en-US"),
            hue: byDay ? "green" : HUES[i % HUES.length],
          };
        })}
      />
    </div>
  );
}
