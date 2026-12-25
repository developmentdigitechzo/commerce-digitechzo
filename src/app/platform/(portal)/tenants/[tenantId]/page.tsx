import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { getPlatformTenantDetail } from "@/server/modules/platform-admin";
import { ButtonLink, Card, EmptyState, KeyValue, PageHeader, SectionTitle } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { storeStatusMeta } from "@/lib/status";
import { formatMicros, tenantStatusMeta } from "@/lib/platform-format";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Organization" };

const MODE = { native: "Created in DigiTechzo", connected: "Connected existing store" } as const;
const PLATFORM = { native: "DigiTechzo", custom: "Custom website", woocommerce: "WooCommerce", shopify: "Shopify" } as const;
const ROLE = { owner: "Owner", admin: "Admin", manager: "Manager", staff: "Staff", analyst: "Analyst" } as const;

export default async function TenantDetailPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const admin = await requirePlatformAdmin();
  const { tenantId } = await params;
  let d;
  try {
    d = await getPlatformTenantDetail(await getDb(), admin, tenantId);
  } catch (e) {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  }
  const members = d.roles.reduce((a, r) => a + r.count, 0);

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Organizations", href: "/platform/tenants" }, { label: d.tenant.name }]}
        title={d.tenant.name}
        actions={
          <>
            <ButtonLink href={`/platform/tenants/${d.tenant.id}/limits`} variant="secondary">
              Usage limits
            </ButtonLink>
            <StatusBadge meta={(tenantStatusMeta[d.tenant.status as keyof typeof tenantStatusMeta] ?? { label: d.tenant.status, tone: "neutral" })} />
          </>
        }
      />

      <Card className="mb-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 sm:grid-cols-4">
          <KeyValue label="Created">{formatDateTime(d.tenant.createdAt)}</KeyValue>
          <KeyValue label="Members">{members}</KeyValue>
          <KeyValue label="Products">{d.counts.products}</KeyValue>
          <KeyValue label="Orders, last 30 days">{d.counts.orders30d}</KeyValue>
        </dl>
      </Card>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="stores">Stores</SectionTitle>
          </div>
          {d.stores.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No stores" />
            </div>
          ) : (
            <ul className="divide-y divide-graphite-200">
              {d.stores.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block break-words font-medium text-navy-900">{s.name}</span>
                    <span className="block text-xs text-graphite-500">
                      {MODE[s.mode as keyof typeof MODE]} · {PLATFORM[s.platform as keyof typeof PLATFORM]}
                    </span>
                    <span className="block break-all text-xs text-graphite-500">{s.slug ? `Address name: ${s.slug}` : "No public address name"}</span>
                  </span>
                  <StatusBadge meta={storeStatusMeta[s.status as keyof typeof storeStatusMeta]} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="team">Roles</SectionTitle>
          </div>
          {d.roles.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No active members" />
            </div>
          ) : (
            <ul className="divide-y divide-graphite-200">
              {d.roles.map((r) => (
                <li key={r.role} className="flex min-h-12 items-center justify-between px-4 py-2 text-sm">
                  <span className="text-graphite-700">{ROLE[r.role as keyof typeof ROLE] ?? r.role}</span>
                  <span className="font-medium tabular-nums">{r.count}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="analytics">Usage counters</SectionTitle>
          </div>
          {d.usage.length === 0 ? (
            <div className="p-4">
              <EmptyState title="Nothing measured yet" body="No usage has been recorded for this organization." />
            </div>
          ) : (
            <ul className="divide-y divide-graphite-200">
              {d.usage.map((u) => (
                <li key={u.metric} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 text-sm">
                  <span className="text-graphite-700">
                    {u.label}
                    <span className="block text-xs text-graphite-500">{u.kind === "gauge" ? "Current value" : `Last ${d.usageWindowDays} days`}</span>
                  </span>
                  <span className="font-medium tabular-nums">
                    {u.quantity.toLocaleString("en-US")} {u.unit}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="ai">AI use</SectionTitle>
          </div>
          <dl className="divide-y divide-graphite-200 text-sm">
            <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
              <dt className="text-graphite-700">This month</dt>
              <dd className="tabular-nums">{d.ai.usedUnits.toLocaleString("en-US")} tokens</dd>
            </div>
            <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
              <dt className="text-graphite-700">Monthly cap</dt>
              <dd className="text-right tabular-nums">
                {d.ai.cap === null ? (
                  <span className="text-graphite-500">No organization cap set (platform default applies)</span>
                ) : (
                  <>
                    {d.ai.cap.toLocaleString("en-US")} tokens
                    {d.ai.usedPct !== null && <span className="block text-xs text-graphite-500">{d.ai.usedPct}% used</span>}
                  </>
                )}
              </dd>
            </div>
            <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
              <dt className="text-graphite-700">Cost, last 30 days (estimate)</dt>
              <dd className="text-right tabular-nums">
                {d.ai.cost30d.length === 0 ? <span className="text-graphite-500">None priced</span> : d.ai.cost30d.map((c) => <span key={c.currency} className="block">{formatMicros(c.currency, c.micros)}</span>)}
              </dd>
            </div>
          </dl>
        </Card>
      </div>

      <Card>
        <div className="border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="info">Recent activity (action names only)</SectionTitle>
        </div>
        {d.recentActions.length === 0 ? (
          <div className="p-4">
            <EmptyState title="No recorded activity" />
          </div>
        ) : (
          <ul className="divide-y divide-graphite-200">
            {d.recentActions.map((a, i) => (
              <li key={i} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span className="break-words font-mono text-xs text-graphite-900">{a.action}</span>
                <span className="text-xs text-graphite-500">{formatDateTime(a.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
