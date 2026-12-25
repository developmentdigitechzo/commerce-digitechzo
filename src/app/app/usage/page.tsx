import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getTenantUsage, type LimitState, type UsageRow } from "@/server/modules/usage-limits";
import { isDomainError } from "@/server/modules/errors";
import { Alert, PageHeader } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { BlockTitle } from "@/components/living/pieces";
import { Helper } from "@/components/living/helper";
import life from "@/components/living/living.module.css";
import { hueClass, type Hue } from "@/lib/page-look";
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

const rowLook: Record<string, { hue: Hue; icon: IconName }> = {
  products: { hue: "marigold", icon: "products" },
  orders_monthly: { hue: "coral", icon: "orders" },
  staff_accounts: { hue: "violet", icon: "team" },
  storage: { hue: "sky", icon: "layers" },
  stores: { hue: "pink", icon: "stores" },
};
const fallbackLook: { hue: Hue; icon: IconName }[] = [
  { hue: "teal", icon: "activity" },
  { hue: "green", icon: "analytics" },
  { hue: "sky", icon: "globe" },
];

/** Fill gauge. Drawn only when a limit exists, from the server's own percentage. */
function Gauge({ pct, label }: { pct: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} className="mt-3 h-3 overflow-hidden rounded-full bg-white">
      <div className={`${life.growX} h-full rounded-full bg-hue`} style={{ width: `${Math.min(100, Math.max(pct > 0 ? 3 : 0, pct))}%` }} />
    </div>
  );
}

function UsageTile({ r, look }: { r: UsageRow; look: { hue: Hue; icon: IconName } }) {
  const meta = stateMeta[r.state];
  return (
    <li className={`${hueClass[look.hue]} group relative flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-card)] bg-hue-soft p-4 transition-transform duration-300 ease-spring hover:-translate-y-1 sm:p-5`} data-testid={`usage-${r.key}`}>
      <span aria-hidden="true" className="absolute -right-5 -top-5 flex h-20 w-20 items-end justify-start rounded-full bg-hue/25 p-4 text-hue-ink transition-transform duration-500 ease-spring group-hover:scale-125">
        <Icon name={look.icon} size="lg" />
      </span>
      <h3 className="pr-12 text-sm font-semibold leading-5 text-hue-ink">{r.label}</h3>
      <p className={`tabular mt-1 break-words font-bold tracking-[-0.04em] text-navy-900 ${r.value === null ? "text-lg leading-10" : "text-[2.25rem] leading-10"}`}>{fmtValue(r)}</p>
      {r.limit !== null && r.usedPct !== null && <Gauge pct={r.usedPct} label={`${r.label} used`} />}
      <p className="mt-2 text-[0.8125rem] font-medium text-graphite-700">
        {r.limit === null ? T.noLimit : `Limit ${nf.format(r.limit)}${r.usedPct !== null ? ` (${r.usedPct}% used)` : ""}`}
      </p>
      {meta && <p className="mt-1.5"><StatusBadge meta={meta} /></p>}
      <p className="mt-auto pt-2 text-xs leading-5 text-graphite-700">{r.source}</p>
    </li>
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
      <div className="flex flex-col gap-8">
        {u.warnings.length > 0 && (
          <Alert tone="warning" title="Usage notice">
            <span data-testid="usage-warnings">
              {u.warnings.map((w) => `${w.label}: ${w.state === "reached" ? "limit reached" : "nearing limit"}`).join("; ")}.
            </span>{" "}
            {T.usageNote}
          </Alert>
        )}
        <section>
          <BlockTitle title="What your workspace uses" hint={T.usageNote} />
          <ul className="stagger grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3" data-testid="usage-list">
            {u.rows.map((r, i) => (
              <UsageTile key={r.key} r={r} look={rowLook[r.key] ?? fallbackLook[i % fallbackLook.length]!} />
            ))}
          </ul>
        </section>

        <section className="on-dark relative overflow-hidden rounded-[var(--radius-card)] bg-navy-900 p-5 text-white sm:p-7">
          <span aria-hidden="true" className="absolute -right-16 -top-20 h-60 w-60 rounded-full bg-accent-700/60" />
          <div className="relative flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold tracking-[-0.025em]">AI usage this month</h2>
              <p className="mt-0.5 text-sm text-white/80">From {formatDateTime(u.period.start, "UTC")}</p>
            </div>
            <Helper className="-mb-4 -mt-2 w-24 rounded-3xl bg-accent-100 p-1 sm:w-28" />
          </div>
          <dl className="relative mt-5 grid grid-cols-1 gap-5 sm:grid-cols-3" data-testid="ai-usage">
            <div>
              <dt className="text-[0.8125rem] font-semibold text-accent-100">AI units used</dt>
              <dd className="tabular text-[2.75rem] font-bold leading-[3.25rem] tracking-[-0.04em]" data-testid="ai-units">{nf.format(u.ai.unitsThisMonth)}</dd>
              <dd className="text-[0.8125rem] text-white/80">{nf.format(u.ai.requestsThisMonth)} successful requests</dd>
            </div>
            <div>
              <dt className="text-[0.8125rem] font-semibold text-accent-100">Monthly AI limit</dt>
              <dd className="mt-1 text-sm leading-6">
                {u.ai.monthlyCap === null ? (
                  <>No limit set for your workspace. The platform safety cap still applies.</>
                ) : (
                  <span className="tabular text-xl font-bold">{nf.format(u.ai.monthlyCap)}{u.ai.usedPct !== null && ` (${u.ai.usedPct}% used)`}</span>
                )}
              </dd>
              {aiMeta && <dd className="mt-1.5"><StatusBadge meta={aiMeta} /></dd>}
              {u.ai.monthlyCap !== null && <dd className="mt-1 text-[0.8125rem] text-white/80">AI requests pause at the cap. Your store is not affected.</dd>}
            </div>
            <div>
              <dt className="text-[0.8125rem] font-semibold text-accent-100">Estimated AI cost</dt>
              <dd className="mt-1 text-xl font-bold leading-7" data-testid="ai-cost">
                {u.ai.estimatedCost.length === 0 ? (u.ai.requestsThisMonth === 0 ? "No AI use yet" : "Not priced") : u.ai.estimatedCost.map((c) => `${(c.micros / 1_000_000).toFixed(4)} ${c.currency}`).join(", ")}
              </dd>
              <dd className="mt-1 text-[0.8125rem] leading-5 text-white/80">An estimate from configured provider prices, not an invoice.{u.ai.unpricedRequests > 0 && ` ${u.ai.unpricedRequests} requests have no price configured.`}</dd>
            </div>
          </dl>
        </section>
      </div>
    </>
  );
}
