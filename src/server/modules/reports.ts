/**
 * Merchant reports for a native store (read-only, saved orders only).
 *
 * - `reports.read` is checked first; the store is resolved through the tenant-scoped lookup, so another
 *   tenant's store id is `not_found`. Every query filters by tenant AND store.
 * - Every number is a count or sum of saved rows in the chosen window. Nothing is estimated or filled in:
 *   an empty result is an empty table ("No data yet" in the UI).
 * - Days follow the store's time zone (src/lib/report-range.ts). Windows are half-open [start, end).
 * - Money stays in integer minor units per currency and is never added across currencies.
 * - Cancelled orders are excluded from sales, products, payments, coupons and customers; the status report
 *   shows them. "Item sales" are line totals after the coupon share, before shipping (tax-inclusive prices include tax).
 * - CSV export is bounded to 10,000 rows, written by `src/lib/csv.ts` (formula-safe), and recorded in the audit log.
 */
import { sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { zonedDayStartUtc, addDays } from "@/lib/dashboard-range";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { toCsv, type CsvCell } from "@/lib/csv";
import { resolveReportRange, type ReportRangeInput, type ResolvedReportRange } from "@/lib/report-range";
import { DomainError } from "./errors";
import { merchantNativeStore } from "./order-core";
import { recordAudit } from "./audit";

export const REPORT_KEYS = ["sales", "status", "products_revenue", "products_units", "payments", "coupons", "refunds", "customers"] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];
export const REPORT_EXPORT_MAX_ROWS = 10_000;
export const TOP_PRODUCTS_ON_SCREEN = 20;

export interface ReportColumn {
  key: string;
  header: string;
  /** `money` cells are minor units read together with the row's `currency`. */
  kind: "text" | "count" | "money";
}
export type ReportRow = Record<string, string | number | null> & { currency?: string };

export interface ReportTable {
  key: ReportKey;
  title: string;
  /** One plain sentence on what is counted. */
  definition: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** True when more rows existed than were returned. */
  truncated: boolean;
  range: ResolvedReportRange;
  /** Short headline numbers for the tiles (already formatted). Empty when there is no data. */
  summary: { label: string; value: string }[];
}

const STATUS_ORDER = ["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"] as const;
const STATUS_LABEL: Record<string, string> = { placed: "Placed", confirmed: "Confirmed", packed: "Packed", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled" };
const METHOD_LABEL: Record<string, string> = { cod: "Cash on delivery", online: "Online payment", counter: "Paid at the counter" };
const REFUND_LABEL: Record<string, string> = { recorded: "Recorded (settled outside DigiTechzo)", sent: "Sent by payment provider" };
const TITLES: Record<ReportKey, string> = {
  sales: "Sales by day",
  status: "Orders by status",
  products_revenue: "Top products by sales",
  products_units: "Top products by units sold",
  payments: "Sales by payment method",
  coupons: "Coupon use",
  refunds: "Refunds",
  customers: "New and repeat customers",
};

type Rows<T> = T[];
const rowsOf = <T>(res: unknown): Rows<T> => (Array.isArray(res) ? res : (res as { rows: unknown[] }).rows) as Rows<T>;
const n = (v: unknown) => Number(v ?? 0);

export function isReportKey(v: unknown): v is ReportKey {
  return typeof v === "string" && (REPORT_KEYS as readonly string[]).includes(v);
}

function sumByCurrency(rows: ReportRow[], key: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.currency ?? "", (m.get(r.currency ?? "") ?? 0) + Number(r[key] ?? 0));
  return m;
}
function moneyTiles(label: string, totals: Map<string, number>): { label: string; value: string }[] {
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([cur, v]) => ({ label: totals.size > 1 ? `${label} (${cur})` : label, value: formatMinor(v, cur) }));
}

export async function getStoreReport(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  report: ReportKey,
  input: ReportRangeInput,
  opts: { now?: Date; limit?: number } = {},
): Promise<ReportTable> {
  authorize(ctx, "reports.read");
  if (!isReportKey(report)) throw new DomainError("validation", "Unknown report.");
  const store = await merchantNativeStore(db, ctx, storeId);
  const now = opts.now ?? new Date();
  const r = resolveReportRange(input, now, store.timezone);
  if (!r.ok) throw new DomainError("validation", r.message);
  const range = r.range;
  const start = zonedDayStartUtc(range.fromDay, range.timeZone);
  const end = zonedDayStartUtc(addDays(range.toDay, 1), range.timeZone);
  const tz = range.timeZone;
  const t = ctx.tenantId;
  const s = store.id;
  const cap = Math.min(Math.max(Math.trunc(opts.limit ?? REPORT_EXPORT_MAX_ROWS), 1), REPORT_EXPORT_MAX_ROWS);
  const base = { key: report, title: TITLES[report], range };
  const scope = sql`o.tenant_id = ${t} and o.store_id = ${s} and o.placed_at >= ${start} and o.placed_at < ${end}`;
  const live = sql`${scope} and o.status <> 'cancelled'`;
  const done = (cols: ReportColumn[], rows: ReportRow[], definition: string, summary: ReportTable["summary"] = [], truncated = false): ReportTable => ({
    ...base,
    definition,
    columns: cols,
    rows,
    truncated,
    summary: rows.length === 0 ? [] : summary,
  });

  if (report === "sales") {
    const res = rowsOf<{ day: string; currency: string; orders: number; value: string; discount: string }>(
      await db.execute(sql`
        select to_char(o.placed_at at time zone ${tz}, 'YYYY-MM-DD') as day, o.currency, count(*)::int as orders,
               coalesce(sum(o.total_minor), 0) as value, coalesce(sum(o.discount_minor), 0) as discount
        from orders o where ${live} group by 1, 2 order by 1, 2 limit ${cap + 1}`),
    );
    const rows: ReportRow[] = res.slice(0, cap).map((x) => {
      const orders = n(x.orders);
      const value = n(x.value);
      return { day: x.day, currency: x.currency, orders, value, discount: n(x.discount), average: orders > 0 ? Math.round(value / orders) : null };
    });
    const orders = rows.reduce((a, x) => a + Number(x.orders), 0);
    return done(
      [
        { key: "day", header: "Day", kind: "text" },
        { key: "currency", header: "Currency", kind: "text" },
        { key: "orders", header: "Orders", kind: "count" },
        { key: "value", header: "Order value", kind: "money" },
        { key: "discount", header: "Coupon discounts", kind: "money" },
        { key: "average", header: "Average order", kind: "money" },
      ],
      rows,
      "Orders placed each day, not cancelled. Order value includes shipping and tax. Days with no orders are not listed.",
      [{ label: "Orders", value: String(orders) }, ...moneyTiles("Order value", sumByCurrency(rows, "value"))],
      res.length > cap,
    );
  }

  if (report === "status") {
    const res = rowsOf<{ status: string; orders: number }>(
      await db.execute(sql`select o.status::text as status, count(*)::int as orders from orders o where ${scope} group by 1`),
    );
    const total = res.reduce((a, x) => a + n(x.orders), 0);
    const byStatus = new Map(res.map((x) => [x.status, n(x.orders)]));
    const ordered = [...STATUS_ORDER.filter((k) => byStatus.has(k)), ...[...byStatus.keys()].filter((k) => !(STATUS_ORDER as readonly string[]).includes(k))];
    const rows: ReportRow[] = ordered.map((k) => ({
      status: STATUS_LABEL[k] ?? k,
      orders: byStatus.get(k) ?? 0,
      share: `${(((byStatus.get(k) ?? 0) / total) * 100).toFixed(1)}%`,
    }));
    return done(
      [
        { key: "status", header: "Status", kind: "text" },
        { key: "orders", header: "Orders", kind: "count" },
        { key: "share", header: "Share of orders", kind: "text" },
      ],
      rows,
      "All orders placed in the period, cancelled ones included, by their status today.",
      [{ label: "Orders placed", value: String(total) }],
    );
  }

  if (report === "products_revenue" || report === "products_units") {
    const order = report === "products_revenue" ? sql`sales desc, units desc` : sql`units desc, sales desc`;
    const res = rowsOf<{ product_id: string; name: string; currency: string; units: string; sales: string }>(
      await db.execute(sql`
        select i.product_id, max(i.product_name) as name, o.currency, sum(i.quantity) as units, sum(i.line_total_minor - i.discount_minor) as sales
        from order_items i join orders o on o.tenant_id = i.tenant_id and o.store_id = i.store_id and o.id = i.order_id
        where i.tenant_id = ${t} and i.store_id = ${s} and ${live}
        group by i.product_id, o.currency order by ${order}, i.product_id limit ${cap + 1}`),
    );
    const rows: ReportRow[] = res.slice(0, cap).map((x) => ({ product: x.name, currency: x.currency, units: n(x.units), sales: n(x.sales) }));
    return done(
      [
        { key: "product", header: "Product", kind: "text" },
        { key: "units", header: "Units sold", kind: "count" },
        { key: "sales", header: "Item sales", kind: "money" },
        { key: "currency", header: "Currency", kind: "text" },
      ],
      rows,
      "Items on orders that are not cancelled, using the product name at the time of the order. Item sales are after the coupon share and before shipping.",
      [],
      res.length > cap,
    );
  }

  if (report === "payments") {
    const res = rowsOf<{ method: string; currency: string; orders: number; value: string; paid: string }>(
      await db.execute(sql`
        select o.payment_method::text as method, o.currency, count(*)::int as orders, coalesce(sum(o.total_minor), 0) as value,
               coalesce(sum(o.total_minor) filter (where o.payment_status = 'paid'), 0) as paid
        from orders o where ${live} group by 1, 2 order by 1, 2 limit ${cap + 1}`),
    );
    const rows: ReportRow[] = res.slice(0, cap).map((x) => ({ method: METHOD_LABEL[x.method] ?? x.method, currency: x.currency, orders: n(x.orders), value: n(x.value), paid: n(x.paid) }));
    return done(
      [
        { key: "method", header: "Payment method", kind: "text" },
        { key: "currency", header: "Currency", kind: "text" },
        { key: "orders", header: "Orders", kind: "count" },
        { key: "value", header: "Order value", kind: "money" },
        { key: "paid", header: "Paid so far", kind: "money" },
      ],
      rows,
      "Orders that are not cancelled, by how the buyer chose to pay. Paid so far counts only orders whose payment is verified or cash is collected.",
      [{ label: "Orders", value: String(rows.reduce((a, x) => a + Number(x.orders), 0)) }],
      res.length > cap,
    );
  }

  if (report === "coupons") {
    const res = rowsOf<{ code: string; currency: string; orders: number; discount: string }>(
      await db.execute(sql`
        select o.discount_code as code, o.currency, count(*)::int as orders, coalesce(sum(o.discount_minor), 0) as discount
        from orders o where ${live} and o.discount_code is not null
        group by 1, 2 order by orders desc, discount desc, code limit ${cap + 1}`),
    );
    const rows: ReportRow[] = res.slice(0, cap).map((x) => ({ code: x.code, currency: x.currency, orders: n(x.orders), discount: n(x.discount) }));
    return done(
      [
        { key: "code", header: "Coupon code", kind: "text" },
        { key: "orders", header: "Orders", kind: "count" },
        { key: "discount", header: "Discount given", kind: "money" },
        { key: "currency", header: "Currency", kind: "text" },
      ],
      rows,
      "Orders that are not cancelled and used a coupon code, with the discount taken off goods.",
      [{ label: "Orders with a coupon", value: String(rows.reduce((a, x) => a + Number(x.orders), 0)) }, ...moneyTiles("Discount given", sumByCurrency(rows, "discount"))],
      res.length > cap,
    );
  }

  if (report === "refunds") {
    const res = rowsOf<{ day: string; status: string; currency: string; refunds: number; amount: string }>(
      await db.execute(sql`
        select to_char(f.created_at at time zone ${tz}, 'YYYY-MM-DD') as day, f.status, f.currency, count(*)::int as refunds, coalesce(sum(f.amount_minor), 0) as amount
        from refunds f where f.tenant_id = ${t} and f.store_id = ${s} and f.created_at >= ${start} and f.created_at < ${end}
        group by 1, 2, 3 order by 1, 2, 3 limit ${cap + 1}`),
    );
    const rows: ReportRow[] = res.slice(0, cap).map((x) => ({ day: x.day, status: REFUND_LABEL[x.status] ?? x.status, currency: x.currency, refunds: n(x.refunds), amount: n(x.amount) }));
    return done(
      [
        { key: "day", header: "Day recorded", kind: "text" },
        { key: "status", header: "Kind", kind: "text" },
        { key: "currency", header: "Currency", kind: "text" },
        { key: "refunds", header: "Refunds", kind: "count" },
        { key: "amount", header: "Amount refunded", kind: "money" },
      ],
      rows,
      "Refunds recorded in the period (by the day they were recorded, not the order day). DigiTechzo moves no money: Recorded means you settled it outside.",
      [{ label: "Refunds", value: String(rows.reduce((a, x) => a + Number(x.refunds), 0)) }, ...moneyTiles("Amount refunded", sumByCurrency(rows, "amount"))],
      res.length > cap,
    );
  }

  // customers: new = no earlier non-cancelled order in this store before the period; repeat = at least one.
  const res = rowsOf<{ is_repeat: boolean; currency: string; customers: number; orders: string; value: string }>(
    await db.execute(sql`
      with c as (
        select o.customer_id, o.currency, count(*) as orders, sum(o.total_minor) as value,
               exists (select 1 from orders p where p.tenant_id = ${t} and p.store_id = ${s} and p.customer_id = o.customer_id
                       and p.status <> 'cancelled' and p.placed_at < ${start}) as is_repeat
        from orders o where ${live} and o.contact_phone is distinct from 'walk-in' group by o.customer_id, o.currency
      )
      select is_repeat, currency, count(*)::int as customers, sum(orders) as orders, sum(value) as value
      from c group by is_repeat, currency order by is_repeat, currency limit ${cap + 1}`),
  );
  const rows: ReportRow[] = res.slice(0, cap).map((x) => ({ group: x.is_repeat ? "Repeat customers" : "New customers", currency: x.currency, customers: n(x.customers), orders: n(x.orders), value: n(x.value) }));
  const sumGroup = (g: string) => rows.filter((x) => x.group === g).reduce((a, x) => a + Number(x.customers), 0);
  return done(
    [
      { key: "group", header: "Group", kind: "text" },
      { key: "currency", header: "Currency", kind: "text" },
      { key: "customers", header: "Customers", kind: "count" },
      { key: "orders", header: "Orders", kind: "count" },
      { key: "value", header: "Order value", kind: "money" },
    ],
    rows,
    "Buyers with at least one order that is not cancelled in the period. New: no earlier order in this store. Repeat: ordered before the period too. A buyer who orders in two currencies is counted in each.",
    [{ label: "New customers", value: String(sumGroup("New customers")) }, { label: "Repeat customers", value: String(sumGroup("Repeat customers")) }],
    res.length > cap,
  );
}

/** Spreadsheet cell for a table cell: money as a plain decimal in major units, everything else as is. */
function csvValue(col: ReportColumn, row: ReportRow): CsvCell {
  const v = row[col.key];
  if (v === null || v === undefined) return "";
  if (col.kind === "money") return minorToMajorString(Number(v), row.currency ?? "USD");
  return v;
}

export function reportToCsv(table: ReportTable): string {
  return toCsv(
    table.columns.map((c) => c.header),
    table.rows.map((r) => table.columns.map((c) => csvValue(c, r))),
  );
}

export async function exportStoreReportCsv(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  report: ReportKey,
  input: ReportRangeInput,
  opts: { now?: Date } = {},
): Promise<{ filename: string; csv: string; rows: number; truncated: boolean }> {
  const table = await getStoreReport(db, ctx, storeId, report, input, { now: opts.now, limit: REPORT_EXPORT_MAX_ROWS });
  const csv = reportToCsv(table);
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId,
    actorType: "user",
    actorId: ctx.userId,
    action: "report.exported",
    targetType: "report",
    targetId: report,
    summary: { report, rows: table.rows.length, from: table.range.fromDay, to: table.range.toDay },
  });
  return { filename: `${report.replace("_", "-")}-${table.range.fromDay}-to-${table.range.toDay}.csv`, csv, rows: table.rows.length, truncated: table.truncated };
}
