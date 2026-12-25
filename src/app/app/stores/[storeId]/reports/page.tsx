import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { REPORT_EXPORT_MAX_ROWS, TOP_PRODUCTS_ON_SCREEN, getStoreReport, isReportKey, type ReportKey, type ReportTable } from "@/server/modules/reports";
import { Alert, ButtonLink, Card, CardHeader, DataTable, EmptyState, PageHeader, SegmentedControl, StatGroup, StatTile, cx, type DataColumn } from "@/components/ui";
import { formatMinor } from "@/lib/money";
import { formatDayKey } from "@/lib/format";
import { DEFAULT_REPORT_PRESET, REPORT_MAX_DAYS, REPORT_PRESETS } from "@/lib/report-range";
import { hueClass, type Hue, type SceneName } from "@/lib/page-look";
import { Scene } from "@/components/art";
import { Icon } from "@/components/icons";
import { CustomRangeForm } from "./custom-range-form";
import { ReportChart } from "./report-chart";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

const TABS: { id: string; label: string; reports: ReportKey[]; hue: Hue; scene: SceneName }[] = [
  { id: "sales", label: "Sales", reports: ["sales"], hue: "green", scene: "money" },
  { id: "status", label: "Order status", reports: ["status"], hue: "coral", scene: "orders" },
  { id: "products", label: "Products", reports: ["products_revenue", "products_units"], hue: "marigold", scene: "products" },
  { id: "payments", label: "Payments", reports: ["payments"], hue: "teal", scene: "connect" },
  { id: "coupons", label: "Coupons", reports: ["coupons"], hue: "pink", scene: "shop" },
  { id: "refunds", label: "Refunds", reports: ["refunds"], hue: "sky", scene: "delivery" },
  { id: "customers", label: "Customers", reports: ["customers"], hue: "violet", scene: "customers" },
];

/** Report picker: a row of picture tiles that scrolls sideways on phones. */
function ReportPicker({ current, href }: { current: string; href: (id: string) => string }) {
  return (
    <nav aria-label="Reports" className="-mx-4 mb-5 overflow-x-auto px-4 py-1 scrollbar-none sm:mx-0 sm:px-0">
      <ul className="stagger flex min-w-max gap-2.5 lg:grid lg:min-w-0 lg:grid-cols-7">
        {TABS.map((t) => {
          const active = t.id === current;
          return (
            <li key={t.id} className={hueClass[t.hue]}>
              <Link
                href={href(t.id)}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "group flex w-[6.25rem] flex-col items-center gap-0.5 rounded-2xl border-2 px-2 pb-2.5 pt-1.5 text-center text-[0.8125rem] font-bold leading-5 transition-[transform,border-color] duration-300 ease-spring active:scale-90 lg:w-auto",
                  active ? "border-navy-900 bg-hue-soft text-navy-900" : "border-transparent bg-hue-soft text-hue-ink hover:-translate-y-1",
                )}
              >
                <Scene name={t.scene} className="h-14 transition-transform duration-300 ease-spring group-hover:scale-110" />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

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

function ReportCard({ table, qs, storeId, hue, titleSuffix }: { table: ReportTable; qs: string; storeId: string; hue: Hue; titleSuffix?: string }) {
  const csv = `/api/app/stores/${storeId}/reports/${table.key}?${qs}`;
  return (
    <Card className={cx(hueClass[hue], "mb-5 overflow-hidden")} as="section">
      <CardHeader
        className="border-b-0"
        title={<span className="text-lg font-bold tracking-[-0.02em] text-navy-900">{`${table.title}${titleSuffix ?? ""}`}</span>}
        description={table.definition}
        actions={
          table.rows.length > 0 ? (
            <a href={csv} download data-testid={`csv-${table.key}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-hue-soft px-4 text-sm font-semibold text-hue-ink transition-transform duration-200 ease-spring hover:-translate-y-0.5 active:scale-95 md:min-h-9">
              <Icon name="docs" size="sm" /> Download CSV
            </a>
          ) : undefined
        }
      />
      <div data-testid={`report-${table.key}`}>
        <ReportChart table={table} />
        {table.rows.length > 0 && <div className="border-t border-graphite-200" />}
        <DataTable
          caption={table.title}
          columns={toColumns(table)}
          rows={table.rows}
          rowKey={(r) => table.columns.map((c) => String(r[c.key] ?? "")).join("|") + String(r.currency ?? "")}
          empty={
            <div className="p-4">
              <EmptyState icon="analytics" title="No data yet" body="No saved orders match this report in the chosen dates." />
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
      <ReportPicker current={tab.id} href={(id) => `${base}?${new URLSearchParams({ tab: id, ...Object.fromEntries(new URLSearchParams(qs)) }).toString()}`} />
      <details className="group mb-5 overflow-hidden rounded-2xl border border-graphite-200 bg-white" open={range.kind === "custom"}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 rounded-2xl px-4 text-sm font-semibold text-navy-900 hover:bg-graphite-50 [&::-webkit-details-marker]:hidden">
          <Icon name="pending" size="sm" className="text-graphite-600" /> Custom dates
          <Icon name="expand" size="sm" className="ml-auto text-graphite-600 transition-transform duration-200 group-open:rotate-180" />
        </summary>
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
        <ReportCard key={t.key} table={t} hue={tab.hue} qs={qs} storeId={storeId} titleSuffix={t.key.startsWith("products") ? ` (top ${TOP_PRODUCTS_ON_SCREEN})` : undefined} />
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
