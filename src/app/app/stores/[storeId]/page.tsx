import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can, type TenantContext } from "@/server/tenancy/permissions";
import type { Store } from "@/server/db/schema";
import { getStore, hasSellableProduct, nativeStoreChecklist, publishBlockers } from "@/server/modules/stores";
import { getStoreIntegration, listActiveKeys } from "@/server/modules/integrations";
import { listRecentEvents } from "@/server/modules/events";
import { isDomainError } from "@/server/modules/errors";
import { Card, KeyValue, PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { eventStatusMeta, integrationStatusMeta, storeStatusMeta } from "@/lib/status";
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
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-graphite-500">
        <Link href="/app/stores" className="hover:underline">
          Stores
        </Link>{" "}
        / <span className="text-graphite-700">{store.name}</span>
      </nav>
      <PageHeader
        eyebrow={store.mode === "native" ? "DigiTechzo store" : "Connected store · Custom website"}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {store.name}
            <span data-testid="store-status">
              <StatusBadge meta={storeStatusMeta[store.status]} />
            </span>
          </span>
        }
      />
      {store.mode === "native" ? (
        <NativeStoreView
          store={store}
          canPublish={can(ctx.role, "store.publish")}
          catalogReady={await hasSellableProduct(await getDb(), ctx.tenantId, store.id)}
        />
      ) : (
        <ConnectedStoreView store={store} ctx={ctx} />
      )}
    </>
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
  if (!integration) return <Card className="p-5 text-sm">No integration found for this store.</Card>;
  const now = new Date();
  return (
    <div className="flex flex-col gap-6">
      <StatusWatcher storeId={storeId} status={integration.status} />
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-navy-900">Connection health</h2>
          <span data-testid="integration-status">
            <StatusBadge meta={integrationStatusMeta[integration.status]} />
          </span>
        </div>
        <p className="mt-2 text-sm text-graphite-700">{integrationStatusMeta[integration.status].hint}</p>
        <dl className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <KeyValue label="Website">{store.websiteUrl ?? "—"}</KeyValue>
          <KeyValue label="Last event received">
            {integration.lastEventAt ? (
              <>
                {formatRelative(integration.lastEventAt, now)}
                <div className="text-xs text-graphite-500">{formatDateTime(integration.lastEventAt)}</div>
              </>
            ) : (
              "No events yet"
            )}
          </KeyValue>
          {integration.connectedAt && <KeyValue label="Connected since">{formatDateTime(integration.connectedAt)}</KeyValue>}
          <KeyValue label="Capabilities">Server events (orders, payments, carts)</KeyValue>
        </dl>
        <div className="mt-5 border-t border-graphite-200 pt-4">
          <div className="text-xs font-medium uppercase tracking-wide text-graphite-500">Active server keys</div>
          {keys.length === 0 ? (
            <p className="mt-1 text-sm text-graphite-700">No active keys.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {keys.map((k) => (
                <li key={k.id} className="flex flex-wrap gap-x-4 gap-y-1">
                  <code className="font-mono text-xs">{k.prefix}…</code>
                  <span className="text-graphite-500">
                    created {formatDateTime(k.createdAt)} · last used {formatRelative(k.lastUsedAt, now)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {can(ctx.role, "integration.manage") && (
          <div className="mt-5 border-t border-graphite-200 pt-4">
            <IntegrationActions storeId={storeId} status={integration.status} />
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-5 py-3">
          <h2 className="text-sm font-semibold text-navy-900">Recent events</h2>
          <span className="text-xs text-graphite-500">Data as of {formatDateTime(now)}</span>
        </div>
        {events === null ? (
          <p className="px-5 py-6 text-sm text-graphite-700">Your role cannot view the event log.</p>
        ) : events.length === 0 ? (
          <p className="px-5 py-6 text-sm text-graphite-700">
            No events received yet. Send a test event with your server key — see the{" "}
            <Link href="/app/developers" className="font-medium text-accent-700 hover:underline">
              Developer Center
            </Link>
            .
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm" data-testid="events-table">
              <thead className="text-xs uppercase tracking-wide text-graphite-500">
                <tr>
                  <th scope="col" className="px-5 py-2 font-medium">Event</th>
                  <th scope="col" className="px-5 py-2 font-medium">Event ID</th>
                  <th scope="col" className="px-5 py-2 font-medium">Occurred</th>
                  <th scope="col" className="px-5 py-2 font-medium">Received</th>
                  <th scope="col" className="px-5 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-graphite-200">
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="px-5 py-2 font-mono text-xs">{e.eventName}</td>
                    <td className="max-w-[12rem] truncate px-5 py-2 font-mono text-xs" title={e.eventId}>
                      {e.eventId}
                    </td>
                    <td className="px-5 py-2 text-graphite-700">{formatDateTime(e.occurredAt)}</td>
                    <td className="px-5 py-2 text-graphite-700">{formatDateTime(e.receivedAt)}</td>
                    <td className="px-5 py-2">
                      <StatusBadge meta={eventStatusMeta[e.processingStatus]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function NativeStoreView({
  store,
  canPublish,
  catalogReady,
}: {
  store: Store;
  canPublish: boolean;
  catalogReady: boolean;
}) {
  const checklist = nativeStoreChecklist(store, catalogReady);
  const blockers = publishBlockers(store, catalogReady);
  const done = checklist.filter((c) => c.state === "complete").length;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <Card className="p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-navy-900">Setup checklist</h2>
          <span className="text-xs text-graphite-500">
            {done} of {checklist.length} complete
          </span>
        </div>
        <ol className="mt-4 flex flex-col divide-y divide-graphite-200">
          {checklist.map((item, i) => (
            <li key={item.key} className="flex items-start gap-3 py-3" data-testid={`checklist-${item.key}`}>
              <span
                aria-hidden="true"
                className={
                  item.state === "complete"
                    ? "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success-700 text-xs text-white"
                    : "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-graphite-300 text-xs text-graphite-500"
                }
              >
                {item.state === "complete" ? "✓" : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-graphite-900">
                  {item.title}
                  {item.required && <span className="ml-2 text-xs font-normal text-graphite-500">Required</span>}
                </div>
                <p className="text-sm text-graphite-700">{item.description}</p>
                {item.key === "catalog" && (
                  <Link href={`/app/stores/${store.id}/products`} className="text-sm font-medium text-accent-700 hover:underline">
                    Manage products
                  </Link>
                )}
              </div>
              <span className="shrink-0 text-xs font-medium">
                {item.state === "complete" && <span className="text-success-700">Complete</span>}
                {item.state === "not_started" && <span className="text-warning-700">Not started</span>}
                {item.state === "unavailable" && <span className="text-graphite-500">Available in a later release</span>}
              </span>
            </li>
          ))}
        </ol>
      </Card>
      <div className="flex flex-col gap-6">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-navy-900">Store profile</h2>
          <dl className="mt-4 grid gap-4">
            <KeyValue label="Country">{store.country}</KeyValue>
            <KeyValue label="Currency">{store.currency}</KeyValue>
            <KeyValue label="Time zone">{store.timezone}</KeyValue>
            <KeyValue label="Created">{formatDateTime(store.createdAt, store.timezone)}</KeyValue>
          </dl>
        </Card>
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-navy-900">Publish</h2>
          {store.status === "active" ? (
            <p className="mt-2 text-sm text-success-700">Published {formatDateTime(store.publishedAt, store.timezone)}.</p>
          ) : (
            <PublishForm storeId={store.id} blockers={blockers.map((b) => b.title)} canPublish={canPublish} />
          )}
        </Card>
      </div>
    </div>
  );
}
