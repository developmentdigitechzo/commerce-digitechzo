import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can, type TenantContext } from "@/server/tenancy/permissions";
import type { Store } from "@/server/db/schema";
import { getStore, loadPublishReadiness, nativeStoreChecklist, publishBlockers, type PublishReadiness } from "@/server/modules/stores";
import { getStoreIntegration, listActiveKeys } from "@/server/modules/integrations";
import { listRecentEvents } from "@/server/modules/events";
import { isDomainError } from "@/server/modules/errors";
import { Card, KeyValue, PageHeader, SectionTitle, TableWrap, buttonClass, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { Icon, StatusGlyph } from "@/components/icons";
import { getAppUrl } from "@/lib/app-url";
import { StatusBadge } from "@/components/status-badge";
import { eventStatusMeta, integrationStatusMeta, operationStatusMeta, storeStatusMeta } from "@/lib/status";
import { wooStatusMeta } from "@/lib/connector-status";
import { getWooOverview } from "@/server/modules/woocommerce";
import { formatDateTime, formatRelative } from "@/lib/format";
import { PublishForm } from "./publish-form";
import { IntegrationActions } from "./integration-actions";
import { StatusWatcher } from "./status-watcher";

export default async function StorePage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: store.name }]}
        eyebrow={
          <span className="inline-flex items-center gap-1.5">
            <Icon name={store.mode === "native" ? "stores" : "integrations"} size="sm" />
            {store.mode === "native" ? "DigiTechzo store" : store.platform === "woocommerce" ? "Connected store · WooCommerce" : "Connected store · Custom website"}
          </span>
        }
        title={
          <span className="flex flex-wrap items-center gap-2">
            {store.name}
            <span data-testid="store-status" className="text-base font-normal">
              <StatusBadge meta={storeStatusMeta[store.status]} />
            </span>
          </span>
        }
        actions={
          can(ctx.role, "analytics.operational") ? (
            <Link href={`/app/stores/${store.id}/dashboard`} data-testid="dashboard-link" className={buttonClass("secondary", undefined, "sm")}>
              <Icon name="analytics" size="sm" /> Dashboard
            </Link>
          ) : undefined
        }
      />
      {store.mode === "native" ? (
        <NativeStoreView
          store={store}
          canPublish={can(ctx.role, "store.publish")}
          canCustomers={can(ctx.role, "customers.read")}
          canCounter={can(ctx.role, "counter.bill")}
          canReviews={can(ctx.role, "reviews.moderate")}
          readiness={await loadPublishReadiness(await getDb(), ctx.tenantId, store.id)}
        />
      ) : store.platform === "woocommerce" ? (
        <WooStoreSummary store={store} ctx={ctx} />
      ) : (
        <ConnectedStoreView store={store} ctx={ctx} />
      )}
    </>
  );
}

/** WooCommerce stores are managed on their connection page; this is the at-a-glance summary. */
async function WooStoreSummary({ store, ctx }: { store: Store; ctx: TenantContext }) {
  const o = await getWooOverview(await getDb(), ctx, store.id);
  const meta = wooStatusMeta(o.integration.status);
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="integrations">WooCommerce connection</SectionTitle>
        <span data-testid="integration-status">
          <StatusBadge meta={meta} />
        </span>
      </div>
      <div className="flex flex-col gap-4 px-4 py-4">
        <p className="text-sm text-graphite-700">{meta.hint}</p>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KeyValue label="Store address">{o.connection?.siteUrl ?? store.websiteUrl ?? "—"}</KeyValue>
          <KeyValue label="Imported products">{o.mirrorCounts.products}</KeyValue>
          <KeyValue label="Imported orders">{o.mirrorCounts.orders}</KeyValue>
          <KeyValue label="Last import">{o.latestImport ? operationStatusMeta[o.latestImport.status].label : "Not run yet"}</KeyValue>
        </dl>
        <div>
          <Link href={`/app/stores/${store.id}/integration`} className={buttonClass("primary")} data-testid="manage-connection">
            Manage WooCommerce connection
          </Link>
        </div>
      </div>
    </Card>
  );
}

async function ConnectedStoreView({ store, ctx }: { store: Store; ctx: TenantContext }) {
  const storeId = store.id;
  const db = await getDb();
  const [integration, keys, events] = await Promise.all([
    getStoreIntegration(db, ctx, storeId),
    listActiveKeys(db, ctx, storeId),
    can(ctx.role, "events.read") ? listRecentEvents(db, ctx, storeId, 25) : Promise.resolve(null),
  ]);
  if (!integration) return <Card className="p-4 text-sm">No integration found for this store.</Card>;
  const now = new Date();
  const meta = integrationStatusMeta[integration.status];
  return (
    <div className="flex flex-col gap-5">
      <StatusWatcher storeId={storeId} status={integration.status} />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="integrations">Connection</SectionTitle>
          <span data-testid="integration-status">
            <StatusBadge meta={meta} />
          </span>
        </div>
        <div className="px-4 py-4">
          {integration.status !== "connected" && <p className="mb-4 text-sm text-graphite-700">{meta.hint}</p>}
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KeyValue label="Website">{store.websiteUrl ?? "—"}</KeyValue>
            <KeyValue label="Last event">
              {integration.lastEventAt ? (
                <span title={formatDateTime(integration.lastEventAt)}>{formatRelative(integration.lastEventAt, now)}</span>
              ) : (
                "No events yet"
              )}
            </KeyValue>
            <KeyValue label="Connected since">{integration.connectedAt ? formatDateTime(integration.connectedAt) : "—"}</KeyValue>
            <KeyValue label="Receives">Orders, payments, carts</KeyValue>
          </dl>
        </div>
        <div className="border-t border-graphite-200">
          <div className="flex items-center gap-2 px-4 pt-3 text-xs font-medium text-graphite-500">
            <Icon name="developers" size="sm" />
            Active server keys
          </div>
          {keys.length === 0 ? (
            <p className="px-4 pb-3 pt-1 text-sm text-graphite-700">None.</p>
          ) : (
            <TableWrap>
              <table className={`${tableClass} mt-1`}>
                <thead className="text-xs text-graphite-500">
                  <tr>
                    <th scope="col" className="px-4 py-1.5 font-medium">Key</th>
                    <th scope="col" className="hidden px-4 py-1.5 font-medium sm:table-cell">Created</th>
                    <th scope="col" className="px-4 py-1.5 font-medium">Last used</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-graphite-100">
                  {keys.map((k) => (
                    <tr key={k.id}>
                      <td className="px-4 py-2 font-mono text-xs">{k.prefix}…</td>
                      <td className="hidden whitespace-nowrap px-4 py-2 text-graphite-700 sm:table-cell">{formatDateTime(k.createdAt)}</td>
                      <td className="whitespace-nowrap px-4 py-2 text-graphite-700">{formatRelative(k.lastUsedAt, now)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </div>
        {can(ctx.role, "integration.manage") && (
          <div className="border-t border-graphite-200 px-4 py-3">
            <IntegrationActions storeId={storeId} status={integration.status} baseUrl={getAppUrl()} />
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="orders">Recent events</SectionTitle>
          <span className="text-xs text-graphite-500">As of {formatDateTime(now)}</span>
        </div>
        {events === null ? (
          <p className="px-4 py-5 text-sm text-graphite-700">Your role cannot view the event log.</p>
        ) : events.length === 0 ? (
          <p className="px-4 py-5 text-sm text-graphite-700">
            No events yet.{" "}
            <Link href="/app/developers" className="font-medium text-accent-700 hover:underline">
              Send a test event
            </Link>
          </p>
        ) : (
          <>
            <ul className="divide-y divide-graphite-200 md:hidden">
              {events.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-xs text-graphite-900">{e.eventName}</div>
                    <div className="mt-0.5 text-xs text-graphite-500">{formatDateTime(e.receivedAt)}</div>
                  </div>
                  <StatusBadge meta={eventStatusMeta[e.processingStatus]} />
                </li>
              ))}
            </ul>
            <TableWrap className="hidden md:block">
              <table className={tableClass} data-testid="events-table">
                <thead className={theadClass}>
                  <tr>
                    <th scope="col" className={thClass}>Event</th>
                    <th scope="col" className={thClass}>Event ID</th>
                    <th scope="col" className={thClass}>Occurred</th>
                    <th scope="col" className={thClass}>Received</th>
                    <th scope="col" className={thClass}>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-graphite-200">
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td className={`${tdClass} font-mono text-xs`}>{e.eventName}</td>
                      <td className={`${tdClass} max-w-[12rem] truncate font-mono text-xs`} title={e.eventId}>
                        {e.eventId}
                      </td>
                      <td className={`${tdClass} whitespace-nowrap text-graphite-700`}>{formatDateTime(e.occurredAt)}</td>
                      <td className={`${tdClass} whitespace-nowrap text-graphite-700`}>{formatDateTime(e.receivedAt)}</td>
                      <td className={tdClass}>
                        <StatusBadge meta={eventStatusMeta[e.processingStatus]} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </>
        )}
      </Card>
    </div>
  );
}

/** Quiet list-style link for the store rail (replaces a wrap of outline buttons). */
const railLink =
  "flex min-h-11 items-center gap-2.5 rounded-lg px-2 text-sm font-medium text-graphite-700 transition-colors duration-150 hover:bg-graphite-100 hover:text-graphite-900 md:min-h-9 [&>svg]:text-graphite-500";

function NativeStoreView({
  store,
  canPublish,
  canCustomers,
  canReviews,
  canCounter,
  readiness,
}: {
  store: Store;
  canPublish: boolean;
  canCustomers: boolean;
  canReviews: boolean;
  canCounter: boolean;
  readiness: PublishReadiness;
}) {
  const checklist = nativeStoreChecklist(store, readiness.catalogReady, readiness);
  const blockers = publishBlockers(store, readiness.catalogReady, readiness);
  const done = checklist.filter((c) => c.state === "complete").length;
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem] lg:items-start">
      <Card>
        <div className="flex items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="check">Setup checklist</SectionTitle>
          <span className="text-xs tabular-nums text-graphite-500">
            {done} of {checklist.length} complete
          </span>
        </div>
        <ol className="divide-y divide-graphite-200">
          {checklist.map((item) => (
            <li key={item.key} className="flex items-start gap-3 px-4 py-3" data-testid={`checklist-${item.key}`}>
              <span
                aria-hidden="true"
                className={
                  item.state === "complete" ? "mt-0.5 text-success-700" : item.state === "not_started" ? "mt-0.5 text-warning-700" : "mt-0.5 text-graphite-300"
                }
              >
                <StatusGlyph icon={item.state === "complete" ? "check" : item.state === "not_started" ? "circle" : "clock"} size="md" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-graphite-900">
                  {item.title}
                  {item.required && <span className="ml-2 text-xs font-normal text-graphite-500">Required</span>}
                </div>
                <p className="text-xs text-graphite-500">{item.description}</p>
                {item.key === "catalog" && (
                  <Link href={`/app/stores/${store.id}/products`} className="text-sm font-medium text-accent-700 hover:underline">
                    Manage products
                  </Link>
                )}
                {(item.key === "payments" || item.key === "shipping_tax") && (
                  <Link href={`/app/stores/${store.id}/settings`} className="text-sm font-medium text-accent-700 hover:underline">
                    Checkout settings
                  </Link>
                )}
                {item.key === "policies" && (
                  <Link href={`/app/stores/${store.id}/storefront`} className="text-sm font-medium text-accent-700 hover:underline">
                    Edit store pages
                  </Link>
                )}
              </div>
              <span className="shrink-0 text-xs font-medium">
                {item.state === "complete" && <span className="text-success-700">Complete</span>}
                {item.state === "not_started" && <span className="text-warning-700">Not started</span>}
                {item.state === "unavailable" && <span className="text-graphite-500">Planned</span>}
              </span>
            </li>
          ))}
        </ol>
      </Card>
      <Card>
        <div className="px-4 py-4">
          <SectionTitle icon="settings">Store profile</SectionTitle>
          <dl className="mt-3 grid grid-cols-2 gap-3">
            <KeyValue label="Country">{store.country}</KeyValue>
            <KeyValue label="Currency">{store.currency}</KeyValue>
            <KeyValue label="Time zone">{store.timezone}</KeyValue>
            <KeyValue label="Created">{formatDateTime(store.createdAt, store.timezone)}</KeyValue>
          </dl>
        </div>
        <div className="flex flex-col gap-2 border-t border-graphite-200 px-4 py-4">
          <SectionTitle icon="storefront">Storefront</SectionTitle>
          <div className="-mx-2 flex flex-col">
            <Link href={`/app/stores/${store.id}/storefront`} data-testid="storefront-link" className={railLink}>
              Storefront settings
            </Link>
            {store.mode === "native" && (
              <Link href={`/app/stores/${store.id}/design`} data-testid="design-link" className={railLink}>
                <Icon name="storefront" size="sm" /> Homepage design
              </Link>
            )}
            <Link href={`/app/stores/${store.id}/orders`} data-testid="orders-link" className={railLink}>
              <Icon name="orders" size="sm" /> Orders
            </Link>
            {store.mode === "native" && canCounter && (
              <Link href={`/app/stores/${store.id}/counter`} data-testid="counter-link" className={railLink}>
                <Icon name="billing" size="sm" /> Counter billing
              </Link>
            )}
            {store.mode === "native" && canCounter && (
              <Link href={`/app/stores/${store.id}/stock-audit`} data-testid="stock-audit-link" className={railLink}>
                <Icon name="orders" size="sm" /> Stock count
              </Link>
            )}
            {store.mode === "native" && (
              <Link href={`/app/stores/${store.id}/day-close`} data-testid="day-close-link" className={railLink}>
                <Icon name="orders" size="sm" /> Day close
              </Link>
            )}
            {canCustomers && (
              <Link href={`/app/stores/${store.id}/customers`} data-testid="customers-link" className={railLink}>
                <Icon name="account" size="sm" /> Customers
              </Link>
            )}
            {canReviews && (
              <Link href={`/app/stores/${store.id}/reviews`} data-testid="reviews-link" className={railLink}>
                <Icon name="star" size="sm" /> Reviews
              </Link>
            )}
            <Link href={`/app/stores/${store.id}/settings`} data-testid="settings-link" className={railLink}>
              Checkout settings
            </Link>
            <a href={`/app/stores/${store.id}/preview`} target="_blank" rel="noopener" data-testid="preview-link" className={railLink}>
              <Icon name="preview" size="sm" /> Preview store
            </a>
            <Link href={`/app/stores/${store.id}/brand`} data-testid="brand-link" className={railLink}>
              <Icon name="ai" size="sm" /> Brand profile
            </Link>
            {store.mode === "native" && (
              <Link href={`/app/stores/${store.id}/domains`} data-testid="domains-link" className={railLink}>
                <Icon name="integrations" size="sm" /> Domains and publishing
              </Link>
            )}
            {store.mode === "native" && (
              <Link href={`/app/stores/${store.id}/seo`} data-testid="seo-link" className={railLink}>
                <Icon name="search" size="sm" /> Search settings
              </Link>
            )}
            {store.mode === "native" && (
              <Link href={`/app/stores/${store.id}/template`} data-testid="template-link" className={railLink}>
                Template and capabilities
              </Link>
            )}
          </div>
        </div>
        <div className="border-t border-graphite-200 px-4 py-4">
          <SectionTitle icon="stores">Publish</SectionTitle>
          {store.status === "active" ? (
            <p className="mt-2 text-sm text-success-700">Published {formatDateTime(store.publishedAt, store.timezone)}</p>
          ) : (
            <PublishForm storeId={store.id} blockers={blockers.map((b) => b.title)} canPublish={canPublish} />
          )}
        </div>
      </Card>
    </div>
  );
}
