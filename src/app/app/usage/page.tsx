import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getTenantUsage, type LimitState, type UsageRow } from "@/server/modules/usage-limits";
import { isDomainError } from "@/server/modules/errors";
import { Alert, Card, PageHeader, SectionTitle } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime } from "@/lib/format";
import { T } from "@/lib/dashboard-copy";
import type { StatusMeta } from "@/lib/status";

export const metadata = { title: "Usage" };
export const dynamic = "force-dynamic";

const stateMeta: Record<LimitState, StatusMeta | null> = {
  no_limit: null,
  ok: { label: "Within limit", tone: "success", icon: "check", hint: "Below the limit." },
  warning: { label: "Nearing limit", tone: "warning", icon: "alert", hint: "Usage passed the warning level. Nothing is blocked." },
  reached: { label: "Limit reached", tone: "warning", icon: "alert", hint: "The limit is reached. This is a notice only: nothing is blocked." },
};

const nf = new Intl.NumberFormat("en");

/** Storage is stored in bytes and shown in megabytes. */
function fmtValue(r: UsageRow): string {
  if (r.value === null) return T.notMeasured;
  return r.unit === "bytes" ? `${(r.value / (1024 * 1024)).toFixed(1)} MB` : nf.format(r.value);
}

function Limit({ r }: { r: UsageRow }) {
  if (r.limit === null) return <span className="text-graphite-500">{T.noLimit}</span>;
  return (
    <span className="tabular-nums">
      {nf.format(r.limit)}
      {r.usedPct !== null && <span className="text-graphite-500"> ({r.usedPct}% used)</span>}
    </span>
  );
}

export default async function UsagePage() {
  const { ctx } = await requireContext();
  let u;
  try {
    u = await getTenantUsage(await getDb(), ctx);
  } catch (e) {
    if (isDomainError(e) && e.code === "forbidden") {
      return (
        <>
          <PageHeader title="Usage" />
          <Alert tone="danger" title="No access">{e.message}</Alert>
        </>
      );
    }
    throw e;
  }
  const aiMeta = stateMeta[u.ai.state];
  return (
    <>
      <PageHeader title="Usage" />
      <div className="flex flex-col gap-5">
        {u.warnings.length > 0 && (
          <Alert tone="warning" title="Usage notice">
            <span data-testid="usage-warnings">
              {u.warnings.map((w) => `${w.label}: ${w.state === "reached" ? "limit reached" : "nearing limit"}`).join("; ")}.
            </span>{" "}
            {T.usageNote}
          </Alert>
        )}
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="analytics">What your workspace uses</SectionTitle>
          </div>
          <ul className="divide-y divide-graphite-200 md:hidden" data-testid="usage-list">
            {u.rows.map((r) => (
              <li key={r.key} className="px-4 py-3" data-testid={`usage-${r.key}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium text-graphite-900">{r.label}</span>
                  <span className="text-sm tabular-nums text-graphite-900">{fmtValue(r)}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2 text-xs text-graphite-500">
                  <span>Limit: <Limit r={r} /></span>
                  {stateMeta[r.state] && <StatusBadge meta={stateMeta[r.state]!} />}
                </div>
                <div className="mt-0.5 text-xs text-graphite-500">{r.source}</div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm" data-testid="usage-table">
              <thead className="border-b border-graphite-200 bg-graphite-50 text-xs text-graphite-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Measure</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Used</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Limit</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">How it is measured</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-graphite-200">
                {u.rows.map((r) => (
                  <tr key={r.key} data-testid={`usage-${r.key}`}>
                    <th scope="row" className="px-4 py-3 font-medium text-graphite-900">{r.label}</th>
                    <td className="px-4 py-3 tabular-nums">{fmtValue(r)}</td>
                    <td className="px-4 py-3"><Limit r={r} /></td>
                    <td className="px-4 py-3">{stateMeta[r.state] ? <StatusBadge meta={stateMeta[r.state]!} /> : <span className="text-graphite-500">No warning</span>}</td>
                    <td className="px-4 py-3 text-graphite-700">{r.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-graphite-200 px-4 py-2 text-xs text-graphite-500">{T.usageNote}</p>
        </Card>

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="ai">AI usage this month</SectionTitle>
            <span className="text-xs text-graphite-500">From {formatDateTime(u.period.start, "UTC")}</span>
          </div>
          <dl className="grid gap-4 px-4 py-3 sm:grid-cols-3" data-testid="ai-usage">
            <div>
              <dt className="text-xs font-medium text-graphite-500">AI units used</dt>
              <dd className="mt-0.5 text-sm tabular-nums text-graphite-900" data-testid="ai-units">{nf.format(u.ai.unitsThisMonth)}</dd>
              <dd className="text-xs text-graphite-500">{nf.format(u.ai.requestsThisMonth)} successful requests</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-graphite-500">Monthly AI limit</dt>
              <dd className="mt-0.5 text-sm text-graphite-900">
                {u.ai.monthlyCap === null ? (
                  <>No limit set for your workspace. The platform safety cap still applies.</>
                ) : (
                  <span className="tabular-nums">{nf.format(u.ai.monthlyCap)}{u.ai.usedPct !== null && ` (${u.ai.usedPct}% used)`}</span>
                )}
              </dd>
              {aiMeta && <dd className="mt-1"><StatusBadge meta={aiMeta} /></dd>}
              {u.ai.monthlyCap !== null && <dd className="text-xs text-graphite-500">AI requests pause at the cap. Your store is not affected.</dd>}
            </div>
            <div>
              <dt className="text-xs font-medium text-graphite-500">Estimated AI cost</dt>
              <dd className="mt-0.5 text-sm text-graphite-900" data-testid="ai-cost">
                {u.ai.estimatedCost.length === 0 ? (u.ai.requestsThisMonth === 0 ? "No AI use yet" : "Not priced") : u.ai.estimatedCost.map((c) => `${(c.micros / 1_000_000).toFixed(4)} ${c.currency}`).join(", ")}
              </dd>
              <dd className="text-xs text-graphite-500">An estimate from configured provider prices, not an invoice.{u.ai.unpricedRequests > 0 && ` ${u.ai.unpricedRequests} requests have no price configured.`}</dd>
            </div>
          </dl>
        </Card>
      </div>
    </>
  );
}
