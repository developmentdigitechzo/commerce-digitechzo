import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { getPlatformTenantDetail } from "@/server/modules/platform-admin";
import { ButtonLink, PageHeader, StatGroup, StatTile } from "@/components/ui";
import { ActionLog, Board, Nothing, Row } from "../../../parts/board";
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
        description={`Created ${formatDateTime(d.tenant.createdAt)}`}
        actions={
          <>
            <ButtonLink href={`/platform/tenants/${d.tenant.id}/limits`} variant="secondary">
              Usage limits
            </ButtonLink>
            <StatusBadge meta={(tenantStatusMeta[d.tenant.status as keyof typeof tenantStatusMeta] ?? { label: d.tenant.status, tone: "neutral" })} />
          </>
        }
      />

      <StatGroup className="mb-4">
        <StatTile label="Members" icon="team" value={members} />
        <StatTile label="Products" icon="products" value={d.counts.products} />
        <StatTile label="Orders, last 30 days" icon="orders" value={d.counts.orders30d} />
      </StatGroup>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Board hue="pink" icon="stores" title="Stores">
          {d.stores.length === 0 ? (
            <Nothing>No stores</Nothing>
          ) : (
            <ul className="grid gap-2">
              {d.stores.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-3 rounded-2xl bg-graphite-50 p-3.5 text-sm">
                  <span className="min-w-0">
                    <span className="block break-words text-base font-bold leading-5 text-navy-900">{s.name}</span>
                    <span className="mt-1 block text-[0.8125rem] text-graphite-700">
                      {MODE[s.mode as keyof typeof MODE]} · {PLATFORM[s.platform as keyof typeof PLATFORM]}
                    </span>
                    <span className="block break-all text-[0.8125rem] text-graphite-600">{s.slug ? `Address name: ${s.slug}` : "No public address name"}</span>
                  </span>
                  <StatusBadge meta={storeStatusMeta[s.status as keyof typeof storeStatusMeta]} />
                </li>
              ))}
            </ul>
          )}
        </Board>

        <Board hue="violet" icon="team" title="Roles">
          {d.roles.length === 0 ? (
            <Nothing>No active members</Nothing>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {d.roles.map((r) => (
                <li key={r.role} className="flex min-h-11 items-center gap-2.5 rounded-full bg-hue-soft pl-4 pr-1.5 text-sm font-semibold text-hue-ink">
                  <span>{ROLE[r.role as keyof typeof ROLE] ?? r.role}</span>
                  <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-white px-2 text-navy-900 tabular">{r.count}</span>
                </li>
              ))}
            </ul>
          )}
        </Board>

        <Board hue="green" icon="analytics" title="Usage counters">
          {d.usage.length === 0 ? (
            <Nothing>Nothing measured yet. No usage has been recorded for this organization.</Nothing>
          ) : (
            <dl>
              {d.usage.map((u) => (
                <Row key={u.metric} label={<>{u.label}<span className="block text-xs text-graphite-600">{u.kind === "gauge" ? "Current value" : `Last ${d.usageWindowDays} days`}</span></>}>
                  {u.quantity.toLocaleString("en-US")} {u.unit}
                </Row>
              ))}
            </dl>
          )}
        </Board>

        <Board hue="marigold" icon="ai" title="AI use">
          {d.ai.usedPct !== null && (
            <div aria-hidden="true" className="mb-2 h-3 overflow-hidden rounded-full bg-hue-soft">
              <span className="block h-full origin-left animate-grow rounded-full bg-hue" style={{ width: `${Math.min(100, d.ai.usedPct)}%` }} />
            </div>
          )}
          <dl>
            <Row label="This month">{d.ai.usedUnits.toLocaleString("en-US")} tokens</Row>
            <Row label="Monthly cap">
              {d.ai.cap === null ? (
                <span className="font-normal text-graphite-600">No organization cap set (platform default applies)</span>
              ) : (
                <>
                  {d.ai.cap.toLocaleString("en-US")} tokens
                  {d.ai.usedPct !== null && <span className="block text-xs text-graphite-600">{d.ai.usedPct}% used</span>}
                </>
              )}
            </Row>
            <Row label="Cost, last 30 days (estimate)">
              {d.ai.cost30d.length === 0 ? <span className="font-normal text-graphite-600">None priced</span> : d.ai.cost30d.map((c) => <span key={c.currency} className="block">{formatMicros(c.currency, c.micros)}</span>)}
            </Row>
          </dl>
        </Board>

        <Board hue="sky" icon="info" title="Recent activity (action names only)" className="lg:col-span-2">
          {d.recentActions.length === 0 ? <Nothing>No recorded activity</Nothing> : <ActionLog rows={d.recentActions.map((a) => ({ action: a.action, meta: formatDateTime(a.at) }))} />}
        </Board>
      </div>
    </>
  );
}
