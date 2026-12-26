import type { ReactNode } from "react";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can, type TenantContext } from "@/server/tenancy/permissions";
import type { Store } from "@/server/db/schema";
import { getStore, loadPublishReadiness, nativeStoreChecklist, publishBlockers, type PublishReadiness } from "@/server/modules/stores";
import { getStoreIntegration, listActiveKeys } from "@/server/modules/integrations";
import { listRecentEvents } from "@/server/modules/events";
import { isDomainError } from "@/server/modules/errors";
import { Card, KeyValue, PageHeader, SectionTitle, StatGroup, StatTile, TableWrap, buttonClass, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { Scene } from "@/components/art";
import { BlockTitle, HuePanel } from "@/components/living/pieces";
import { JourneyRoad, JourneyStrip } from "@/components/living/journey";
import { Awning, ShopWindow, shopMood } from "@/components/living/shop";
import type { Hue, SceneName } from "@/lib/page-look";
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
    <div className="flex flex-col gap-5">
      <PlugCard store={store} badge={<StatusBadge meta={meta} />} title="WooCommerce connection" hint={meta.hint}>
        <Link href={`/app/stores/${store.id}/integration`} className={buttonClass("primary")} data-testid="manage-connection">
          Manage WooCommerce connection
        </Link>
      </PlugCard>
      <StatGroup>
        <StatTile icon="products" label="Imported products" value={o.mirrorCounts.products} />
        <StatTile icon="orders" label="Imported orders" value={o.mirrorCounts.orders} />
        <StatTile icon="activity" label="Last import" value={<span className="text-lg leading-7">{o.latestImport ? operationStatusMeta[o.latestImport.status].label : "Not run yet"}</span>} />
      </StatGroup>
      <Card className="px-5 py-4">
        <dl>
          <KeyValue label="Store address">{o.connection?.siteUrl ?? store.websiteUrl ?? "—"}</KeyValue>
        </dl>
      </Card>
    </div>
  );
}

/** Connection hero: the shop, its cable and the saved connection state. */
function PlugCard({ store, badge, title, hint, children }: { store: Store; badge: ReactNode; title: string; hint?: string; children?: ReactNode }) {
  return (
    <HuePanel hue="violet" className="sm:p-6">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-7">
        <ShopWindow mood={shopMood(store)} className="w-44 shrink-0 rounded-2xl bg-white p-2 sm:w-52" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-[-0.025em] text-navy-900">{title}</h2>
            <span data-testid="integration-status">{badge}</span>
          </div>
          {hint && <p className="mt-1.5 text-sm leading-6 text-graphite-700">{hint}</p>}
          {children && <div className="mt-3">{children}</div>}
        </div>
      </div>
    </HuePanel>
  );
}

function EventBolt() {
  return (
    <span aria-hidden="true" className="hue-violet flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-hue-soft text-hue-ink">
      <Icon name="bolt" size="sm" />
    </span>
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
      <PlugCard store={store} badge={<StatusBadge meta={meta} />} title="Connection" hint={integration.status !== "connected" ? meta.hint : "A valid event was received from this website."}>
        <JourneyStrip
          items={[
            { key: "registered", title: "Website added", state: "complete" },
            { key: "key", title: "Server key issued", state: keys.length > 0 ? "complete" : "not_started" },
            { key: "first_event", title: "First event received", state: integration.lastEventAt ? "complete" : "not_started" },
          ]}
        />
      </PlugCard>
      <Card>
        <dl className="grid grid-cols-1 gap-4 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
          <KeyValue label="Website">{store.websiteUrl ?? "—"}</KeyValue>
          <KeyValue label="Last event">
            {integration.lastEventAt ? <span title={formatDateTime(integration.lastEventAt)}>{formatRelative(integration.lastEventAt, now)}</span> : "No events yet"}
          </KeyValue>
          <KeyValue label="Connected since">{integration.connectedAt ? formatDateTime(integration.connectedAt) : "—"}</KeyValue>
          <KeyValue label="Receives">Orders, payments, carts</KeyValue>
        </dl>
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
                <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                  <EventBolt />
                  <div className="min-w-0 flex-1">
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
                      <td className={`${tdClass} font-mono text-xs`}><span className="flex items-center gap-2.5"><EventBolt />{e.eventName}</span></td>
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

interface Room {
  href: string;
  label: string;
  icon: IconName;
  testId: string;
  external?: boolean;
}

/** One aisle of the shop: a coloured panel with its doors. Every door is a real page this role can open. */
function Aisle({ hue, scene, title, rooms }: { hue: Hue; scene: SceneName; title: string; rooms: Room[] }) {
  const door =
    "group/door flex min-h-12 items-center gap-2.5 rounded-2xl bg-white px-3 py-2 text-sm font-semibold leading-5 text-navy-900 transition-transform duration-200 ease-spring hover:-translate-y-0.5 active:scale-95";
  if (rooms.length === 0) return null;
  return (
    <HuePanel hue={hue}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <h3 className="pb-1 text-lg font-bold tracking-[-0.02em] text-navy-900">{title}</h3>
        <Scene name={scene} className="-mt-2 h-20 shrink-0" />
      </div>
      <ul className="stagger grid grid-cols-2 gap-2">
        {rooms.map((r) => {
          const inner = (
            <>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-hue-soft text-hue-ink transition-transform duration-300 ease-spring group-hover/door:-rotate-6 group-hover/door:scale-110">
                <Icon name={r.icon} size="sm" />
              </span>
              <span className="min-w-0 break-words">{r.label}</span>
            </>
          );
          return (
            <li key={r.href} className="grid last:odd:col-span-2">
              {r.external ? (
                <a href={r.href} target="_blank" rel="noopener" data-testid={r.testId} className={door}>
                  {inner}
                </a>
              ) : (
                <Link href={r.href} data-testid={r.testId} className={door}>
                  {inner}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </HuePanel>
  );
}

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
  const live = store.status === "active";
  const b = `/app/stores/${store.id}`;
  const stepLink = "mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent-700 hover:underline md:min-h-8";

  const road = (
    <HuePanel hue="pink" className="sm:p-6">
      <BlockTitle
        title={live ? "Setup checklist" : "The road to opening day"}
        hint={live ? undefined : "Do these in any order. Your shop opens when the required ones are complete."}
        end={
          <span className="tabular rounded-full bg-white px-3 py-1 text-[0.8125rem] font-semibold text-hue-ink">
            {done} of {checklist.length} complete
          </span>
        }
      />
      <JourneyRoad
        steps={checklist.map((item) => ({
          ...item,
          action:
            item.key === "catalog" ? (
              <Link href={`${b}/products`} className={stepLink}>Manage products</Link>
            ) : item.key === "payments" || item.key === "shipping_tax" ? (
              <Link href={`${b}/settings`} className={stepLink}>Checkout settings</Link>
            ) : item.key === "policies" ? (
              <Link href={`${b}/storefront`} className={stepLink}>Edit store pages</Link>
            ) : undefined,
        }))}
      />
    </HuePanel>
  );

  return (
    <div className="flex flex-col gap-8">
      <section className="hue-pink overflow-hidden rounded-[var(--radius-card)] border border-graphite-200 bg-white shadow-e1">
        <Awning />
        <div className="flex flex-col gap-4 px-5 pb-5 pt-4 sm:flex-row sm:items-center sm:px-7">
          <ShopWindow mood={shopMood(store)} className="w-44 shrink-0 self-center sm:w-52" />
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold tracking-[-0.025em] text-navy-900">{live ? "Your shop is open" : blockers.length === 0 ? "Ready to lift the shutter" : "The shutter is still down"}</h2>
            {live ? (
              <p className="mt-1 text-sm font-medium text-success-700">Published {formatDateTime(store.publishedAt, store.timezone)}</p>
            ) : (
              <PublishForm storeId={store.id} blockers={blockers.map((x) => x.title)} canPublish={canPublish} />
            )}
          </div>
          <dl className="grid shrink-0 grid-cols-2 gap-x-6 gap-y-3 rounded-2xl bg-graphite-50 px-4 py-3 sm:w-64">
            <KeyValue label="Country">{store.country}</KeyValue>
            <KeyValue label="Currency">{store.currency}</KeyValue>
            <KeyValue label="Time zone">{store.timezone}</KeyValue>
            <KeyValue label="Created">{formatDateTime(store.createdAt, store.timezone)}</KeyValue>
          </dl>
        </div>
      </section>

      {!live && road}

      <section>
        <BlockTitle title="Walk your shop" hint="Everything for this store, aisle by aisle" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Aisle
            hue="coral"
            scene="orders"
            title="Sell"
            rooms={[
              { href: `${b}/orders`, label: "Orders", icon: "orders", testId: "orders-link" },
              ...(canCounter ? [{ href: `${b}/counter`, label: "Counter billing", icon: "billing", testId: "counter-link" } as const] : []),
              ...(canCustomers ? [{ href: `${b}/customers`, label: "Customers", icon: "customers", testId: "customers-link" } as const] : []),
              ...(canReviews ? [{ href: `${b}/reviews`, label: "Reviews", icon: "star", testId: "reviews-link" } as const] : []),
            ]}
          />
          <Aisle
            hue="violet"
            scene="shop"
            title="Look"
            rooms={[
              { href: `${b}/design`, label: "Homepage design", icon: "storefront", testId: "design-link" },
              { href: `${b}/brand`, label: "Brand profile", icon: "ai", testId: "brand-link" },
              { href: `${b}/storefront`, label: "Storefront settings", icon: "stores", testId: "storefront-link" },
              { href: `${b}/preview`, label: "Preview store", icon: "preview", testId: "preview-link", external: true },
              { href: `${b}/template`, label: "Template and capabilities", icon: "template", testId: "template-link" },
            ]}
          />
          <Aisle
            hue="green"
            scene="count"
            title="Run"
            rooms={[
              ...(canCounter ? [{ href: `${b}/stock-audit`, label: "Stock count", icon: "checklist", testId: "stock-audit-link" } as const] : []),
              { href: `${b}/day-close`, label: "Day close", icon: "lock", testId: "day-close-link" },
              { href: `${b}/settings`, label: "Checkout settings", icon: "settings", testId: "settings-link" },
            ]}
          />
          <Aisle
            hue="sky"
            scene="globe"
            title="Get found"
            rooms={[
              { href: `${b}/domains`, label: "Domains and publishing", icon: "globe", testId: "domains-link" },
              { href: `${b}/seo`, label: "Search settings", icon: "search", testId: "seo-link" },
            ]}
          />
        </div>
      </section>

      {live && road}
    </div>
  );
}
