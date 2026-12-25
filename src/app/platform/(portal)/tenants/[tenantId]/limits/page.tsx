import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { getTenantEntitlements } from "@/server/modules/platform-limits";
import { Alert, Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { LimitForm } from "./limit-form";

export const metadata = { title: "Limits" };
export const dynamic = "force-dynamic";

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
        {v.rows.map((r) => (
          <Card key={r.key} as="section">
            <CardHeader
              title={r.label}
              actions={<Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge>}
              description={r.key.endsWith("_monthly") ? "Counted per UTC calendar month." : "Counted now."}
            />
            <div className="grid gap-4 p-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
              <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-1">
                <div>
                  <dt className="text-[0.8125rem] font-medium text-graphite-500">Used now</dt>
                  <dd className="tabular text-graphite-900" data-testid={`usage-${r.key}`}>
                    {r.usage === null ? "Not measured" : `${r.usage.toLocaleString("en-US")} ${r.unit}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[0.8125rem] font-medium text-graphite-500">Limit</dt>
                  <dd className="tabular text-graphite-900" data-testid={`limit-${r.key}`}>
                    {r.limit === null ? "Unlimited (no limit set)" : `${r.limit.toLocaleString("en-US")} ${r.unit}${r.usedPct !== null ? ` (${r.usedPct}% used)` : ""}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[0.8125rem] font-medium text-graphite-500">Warning at</dt>
                  <dd className="tabular text-graphite-900">{r.limit === null ? "Not applicable" : r.warnPct === null ? "Only when reached" : `${r.warnPct}%`}</dd>
                </div>
              </dl>
              {v.canEdit ? <LimitForm tenantId={v.tenant.id} limitKey={r.key} label={r.label} min={r.min} max={r.max} limit={r.limit} warnPct={r.warnPct} /> : <p className="text-sm text-graphite-500">Last changed {r.updatedAt ? formatDateTime(r.updatedAt) : "never"}.</p>}
            </div>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader title="Recent changes" description="Newest first. Kept for staff only." />
        {v.changes.length === 0 ? (
          <div className="p-4">
            <EmptyState title="No changes yet" />
          </div>
        ) : (
          <ul className="divide-y divide-graphite-200" data-testid="limit-changes">
            {v.changes.map((c) => (
              <li key={c.id} className="flex flex-col gap-0.5 px-5 py-3 text-sm">
                <span className="text-graphite-900">
                  {c.limitKey}: {c.oldValue === null ? "unlimited" : c.oldValue.toLocaleString("en-US")} to {c.newValue === null ? "unlimited" : c.newValue.toLocaleString("en-US")}
                </span>
                <span className="break-words text-graphite-600">Reason: {c.reason}</span>
                <span className="text-xs text-graphite-500">
                  {c.by ?? "Unknown staff"} · {formatDateTime(c.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
