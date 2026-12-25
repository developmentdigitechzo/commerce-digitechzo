import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { getTenantEntitlements } from "@/server/modules/platform-limits";
import { Alert, Badge, Disclosure, PageHeader, cx } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import type { Hue } from "@/lib/page-look";
import { Board, Nothing } from "../../../../parts/board";
import { LimitForm } from "./limit-form";

export const metadata = { title: "Limits" };
export const dynamic = "force-dynamic";

const HUES: Hue[] = ["violet", "green", "marigold", "pink"];
const STATE = {
  no_limit: { label: "Unlimited", tone: "neutral" },
  ok: { label: "Within limit", tone: "success" },
  warning: { label: "Warning level", tone: "warning" },
  reached: { label: "Limit reached", tone: "danger" },
} as const;

export default async function TenantLimitsPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const admin = await requirePlatformAdmin();
  const { tenantId } = await params;
  let v;
  try {
    v = await getTenantEntitlements(await getDb(), admin, tenantId);
  } catch (e) {
    if (isDomainError(e) && e.code === "not_found") notFound();
    if (isDomainError(e) && e.code === "forbidden") return <Alert tone="danger" title="No access">{e.message}</Alert>;
    throw e;
  }
  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Organizations", href: "/platform/tenants" }, { label: v.tenant.name, href: `/platform/tenants/${v.tenant.id}` }, { label: "Limits" }]}
        title="Usage limits"
        description="Limits only warn the merchant; they never block checkout or orders. No row means unlimited. There are no built-in plans or prices."
      />
      {!v.canEdit && (
        <div className="mb-5">
          <Alert tone="info" title="Read only">
            Only a platform owner can change limits.
          </Alert>
        </div>
      )}
      <div className="mb-6 flex flex-col gap-4" data-testid="limits-list">
        {v.rows.map((r, i) => (
          <Board
            key={r.key}
            hue={HUES[i % HUES.length]!}
            icon="analytics"
            title={r.label}
            note={r.key.endsWith("_monthly") ? "Counted per UTC calendar month." : "Counted now."}
            aside={<Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge>}
          >
            {r.usedPct !== null && (
              <div aria-hidden="true" className="mb-4 h-4 overflow-hidden rounded-full bg-hue-soft">
                <span className={cx("block h-full origin-left animate-grow rounded-full", r.state === "reached" ? "bg-danger-600" : "bg-hue")} style={{ width: `${Math.min(100, r.usedPct)}%` }} />
              </div>
            )}
            <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
              <dl className="grid grid-cols-2 content-start gap-3 text-sm lg:grid-cols-1">
                <div>
                  <dt className="text-[0.8125rem] font-medium text-graphite-600">Used now</dt>
                  <dd className="text-2xl font-bold tracking-[-0.03em] text-navy-900 tabular" data-testid={`usage-${r.key}`}>
                    {r.usage === null ? "Not measured" : `${r.usage.toLocaleString("en-US")} ${r.unit}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[0.8125rem] font-medium text-graphite-600">Limit</dt>
                  <dd className="tabular text-graphite-900" data-testid={`limit-${r.key}`}>
                    {r.limit === null ? "Unlimited (no limit set)" : `${r.limit.toLocaleString("en-US")} ${r.unit}${r.usedPct !== null ? ` (${r.usedPct}% used)` : ""}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[0.8125rem] font-medium text-graphite-600">Warning at</dt>
                  <dd className="tabular text-graphite-900">{r.limit === null ? "Not applicable" : r.warnPct === null ? "Only when reached" : `${r.warnPct}%`}</dd>
                </div>
              </dl>
              {v.canEdit ? (
                <Disclosure summary={r.limit === null ? "Set a limit" : "Change this limit"} className="self-start">
                  <LimitForm tenantId={v.tenant.id} limitKey={r.key} label={r.label} min={r.min} max={r.max} limit={r.limit} warnPct={r.warnPct} />
                </Disclosure>
              ) : <p className="text-sm text-graphite-600">Last changed {r.updatedAt ? formatDateTime(r.updatedAt) : "never"}.</p>}
            </div>
          </Board>
        ))}
      </div>
      <Board hue="sky" icon="info" title="Recent changes" note="Newest first. Kept for staff only.">
        {v.changes.length === 0 ? (
          <Nothing>No changes yet</Nothing>
        ) : (
          <ul className="divide-y divide-graphite-200" data-testid="limit-changes">
            {v.changes.map((c) => (
              <li key={c.id} className="flex flex-col gap-0.5 py-3 text-sm">
                <span className="text-graphite-900">
                  {c.limitKey}: {c.oldValue === null ? "unlimited" : c.oldValue.toLocaleString("en-US")} to {c.newValue === null ? "unlimited" : c.newValue.toLocaleString("en-US")}
                </span>
                <span className="break-words text-graphite-600">Reason: {c.reason}</span>
                <span className="text-xs text-graphite-600">
                  {c.by ?? "Unknown staff"} · {formatDateTime(c.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Board>
    </>
  );
}
