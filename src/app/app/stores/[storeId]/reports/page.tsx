import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { REPORT_EXPORT_MAX_ROWS, TOP_PRODUCTS_ON_SCREEN, getStoreReport, isReportKey, type ReportKey, type ReportTable } from "@/server/modules/reports";
import { Alert, ButtonLink, Card, CardHeader, DataTable, EmptyState, PageHeader, SegmentedControl, StatGroup, StatTile, Tabs, type DataColumn } from "@/components/ui";
import { formatMinor } from "@/lib/money";
import { formatDayKey } from "@/lib/format";
import { DEFAULT_REPORT_PRESET, REPORT_MAX_DAYS, REPORT_PRESETS } from "@/lib/report-range";
import { CustomRangeForm } from "./custom-range-form";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

const TABS: { id: string; label: string; reports: ReportKey[] }[] = [
  { id: "sales", label: "Sales", reports: ["sales"] },
  { id: "status", label: "Order status", reports: ["status"] },
  { id: "products", label: "Products", reports: ["products_revenue", "products_units"] },
  { id: "payments", label: "Payments", reports: ["payments"] },
  { id: "coupons", label: "Coupons", reports: ["coupons"] },
  { id: "refunds", label: "Refunds", reports: ["refunds"] },
  { id: "customers", label: "Customers", reports: ["customers"] },
];

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

function toColumns(t: ReportTable): DataColumn<ReportTable["rows"][number]>[] {
  const visible = t.columns.filter((c) => !(c.key === "currency" && t.columns.some((x) => x.kind === "money")));
  return visible.map((c, i) => ({
    key: c.key,
    header: c.header,
    align: c.kind === "text" ? "left" : "right",
    mobile: i === 0 ? "title" : c.kind === "money" ? "end" : "meta",
    cell: (row) => {
      const v = row[c.key];
      let out: string;
      if (v === null || v === undefined) out = "—";
      else if (c.kind === "money") out = formatMinor(Number(v), row.currency ?? "USD");
      else if (c.kind === "count") out = Number(v).toLocaleString("en-US");
      else if (c.key === "day" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) out = formatDayKey(v);
      else out = String(v);
      // On phones the list has no column headers: show the label inline (hidden from md up, where the table has headers).
      return i === 0 ? out : (
        <>
          <span aria-hidden="true" className="text-graphite-400 md:hidden">{c.header}: </span>
          {out}
        </>
      );
    },
  }));
}

function ReportCard({ table, qs, storeId, titleSuffix }: { table: ReportTable; qs: string; storeId: string; titleSuffix?: string }) {
  const csv = `/api/app/stores/${storeId}/reports/${table.key}?${qs}`;
  return (
    <Card className="mb-5" as="section">
      <CardHeader
        title={`${table.title}${titleSuffix ?? ""}`}
        description={table.definition}
        actions={
          table.rows.length > 0 ? (
            <a href={csv} download data-testid={`csv-${table.key}`} className="inline-flex min-h-11 items-center rounded-lg border border-graphite-300 bg-white px-3.5 text-sm font-medium text-graphite-900 hover:bg-graphite-50 md:min-h-9">
              Download CSV
            </a>
          ) : undefined
        }
      />
      <div data-testid={`report-${table.key}`}>
        <DataTable
          caption={table.title}
          columns={toColumns(table)}
          rows={table.rows}
          rowKey={(r) => table.columns.map((c) => String(r[c.key] ?? "")).join("|") + String(r.currency ?? "")}
          empty={
            <div className="p-4">
              <EmptyState title="No data yet" body="No saved orders match this report in the chosen dates." />
            </div>
          }
        />
      </div>
      {table.truncated && <p className="border-t border-graphite-200 px-5 py-3 text-xs text-graphite-500">Showing the first {table.rows.length.toLocaleString("en-US")} rows.</p>}
    </Card>
  );
}

export default async function ReportsPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<SP> }) {
  const { storeId } = await params;
  const sp = await searchParams;
  const { ctx } = await requireContext();
  const tab = TABS.find((t) => t.id === one(sp.tab)) ?? TABS[0]!;
  const input = { range: one(sp.range) ?? String(DEFAULT_REPORT_PRESET), from: one(sp.from), to: one(sp.to) };
  const db = await getDb();
  let rangeError: string | null = null;
  let tables: ReportTable[] = [];

  const load = async (i: { range: string; from?: string | null; to?: string | null }) =>
    Promise.all(tab.reports.map((k) => getStoreReport(db, ctx, storeId, k, i, { limit: k === "products_revenue" || k === "products_units" ? TOP_PRODUCTS_ON_SCREEN : 500 })));
  try {
    tables = await load(input);
  } catch (e) {
    if (isDomainError(e) && e.code === "not_found") notFound();
    if (isDomainError(e) && e.code === "forbidden") return <Alert tone="danger" title="No access">Reports are available to owners, admins, managers and analysts.</Alert>;
    if (isDomainError(e) && e.code === "validation" && isReportKey(tab.reports[0])) {
      // Bad dates: say so, then show the default period so the page is never blank.
      rangeError = e.message;
      try {
        tables = await load({ range: String(DEFAULT_REPORT_PRESET) });
      } catch (e2) {
        if (isDomainError(e2) && e2.code === "validation") return <Alert tone="info" title="Reports are for stores created in DigiTechzo">{e2.message}</Alert>;
        throw e2;
      }
    } else throw e;
  }
  const range = tables[0]!.range;
  const qs = new URLSearchParams(range.kind === "custom" ? { range: "custom", from: range.fromDay, to: range.toDay } : { range: range.kind }).toString();
  const base = `/app/stores/${storeId}/reports`;
  const summary = tables.flatMap((t) => t.summary).slice(0, 4);

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: "Store", href: `/app/stores/${storeId}` }, { label: "Reports" }]}
        title="Reports"
        description={`From saved orders only. ${formatDayKey(range.fromDay)} to ${formatDayKey(range.toDay)} (${range.days} ${range.days === 1 ? "day" : "days"}), ${range.timeZone} time.`}
        actions={
          <SegmentedControl
            label="Date range"
            items={REPORT_PRESETS.map((n) => ({ href: `${base}?tab=${tab.id}&range=${n}`, label: `${n} days`, active: range.kind === String(n) }))}
          />
        }
      />
      {rangeError && (
        <div className="mb-4">
          <Alert tone="warning" title="Those dates were not used">
            {rangeError} Showing the last {DEFAULT_REPORT_PRESET} days instead.
          </Alert>
        </div>
      )}
      <Tabs label="Reports" items={TABS.map((t) => ({ href: `${base}?${new URLSearchParams({ tab: t.id, ...Object.fromEntries(new URLSearchParams(qs)) }).toString()}`, label: t.label, active: t.id === tab.id }))} />
      <details className="mb-5 rounded-[var(--radius-control)] border border-graphite-200 bg-white" open={range.kind === "custom"}>
        <summary className="flex min-h-11 cursor-pointer items-center px-3.5 text-sm font-medium text-graphite-900">Custom dates</summary>
        <div className="border-t border-graphite-200 p-3.5">
          <CustomRangeForm tab={tab.id} from={range.kind === "custom" ? range.fromDay : ""} to={range.kind === "custom" ? range.toDay : ""} maxDays={REPORT_MAX_DAYS} />
        </div>
      </details>
      {summary.length > 0 && (
        <div className="mb-5" data-testid="report-summary">
          <StatGroup>
            {summary.map((s) => (
              <StatTile key={s.label} label={s.label} value={s.value} />
            ))}
          </StatGroup>
        </div>
      )}
      {tables.map((t) => (
        <ReportCard key={t.key} table={t} qs={qs} storeId={storeId} titleSuffix={t.key.startsWith("products") ? ` (top ${TOP_PRODUCTS_ON_SCREEN})` : undefined} />
      ))}
      <p className="text-xs text-graphite-500">CSV downloads hold up to {REPORT_EXPORT_MAX_ROWS.toLocaleString("en-US")} rows per report. Amounts in a CSV are plain numbers in the order currency.</p>
      <div className="mt-3">
        <ButtonLink href={`/app/stores/${storeId}/dashboard`} variant="ghost">
          Back to dashboard
        </ButtonLink>
      </div>
    </>
  );
}
