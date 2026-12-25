import { notFound, redirect } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getWooOverview, IMPORT_LIMITS, listImportedOrders, listImportedProducts } from "@/server/modules/woocommerce";
import { isDomainError } from "@/server/modules/errors";
import { EmptyState, KeyValue, PageHeader, TableWrap, cx, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { Panel } from "@/components/studio/panel";
import { CableScene, type LinkState } from "@/components/studio/scenes";
import { operationStatusMeta } from "@/lib/status";
import { IMPORT_PHASE_LABEL, wooStatusMeta } from "@/lib/connector-status";
import { formatDateTime, formatRelative } from "@/lib/format";
import { getAppUrl } from "@/lib/app-url";
import { CredentialsForm, DisconnectForm, ImportControls, RemoveKeysForm, RotateWebhookSecretForm, TestConnectionForm } from "./woo-forms";

export const metadata = { title: "WooCommerce connection" };
export const dynamic = "force-dynamic";

const FAILURE_HELP: Record<string, string> = {
  auth: "Check that you copied both keys completely and that the key has Read permission (WooCommerce, Settings, Advanced, REST API).",
  not_found: "Check the store address and that the WooCommerce plugin is active. Pretty permalinks must be on for the REST API.",
  blocked: "Use the public address of your store. Private and internal network addresses are never contacted.",
  invalid_url: "Use the full https address of your store.",
  redirect: "Enter the exact address your store ends up on in the browser (with or without www).",
  unreachable: "Your store did not answer in time. Check that the site is online, then test again.",
  invalid_response: "The address answered, but not like a WooCommerce store. Check the address.",
};

export default async function WooIntegrationPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  if (store.platform !== "woocommerce") redirect(`/app/stores/${storeId}`);

  const overview = await getWooOverview(db, ctx, storeId);
  const canData = can(ctx.role, "connector.data.read");
  const [products, orders] = canData
    ? await Promise.all([listImportedProducts(db, ctx, storeId, 10), listImportedOrders(db, ctx, storeId, 10)])
    : [[], []];
  const manage = can(ctx.role, "integration.manage");
  const sync = can(ctx.role, "connector.sync");
  const now = new Date();
  const { integration, connection, credentials, latestImport, mirrorCounts } = overview;
  const meta = wooStatusMeta(integration.status);
  const disconnected = integration.status === "disconnected";
  // Connected only when the saved status says so; every other status shows the plug apart.
  const linkState: LinkState = integration.status === "connected" ? "connected" : disconnected ? "off" : integration.status === "attention_required" ? "trouble" : "waiting";
  const importActive = latestImport && (latestImport.status === "queued" || latestImport.status === "in_progress");
  const baseUrl = getAppUrl();
  const p = latestImport?.progress ?? null;
  const currency = connection?.currency ?? "";

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${storeId}` }, { label: "WooCommerce connection" }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            WooCommerce connection
            <span data-testid="woo-status" className="text-base font-normal">
              <StatusBadge meta={meta} />
            </span>
          </span>
        }
      />
      <div className="max-md:[&_button]:min-h-12 flex flex-col gap-6">
        {/* Connection: the cable is drawn from the saved status only */}
        <section className="on-dark relative overflow-hidden rounded-[var(--radius-panel)] bg-navy-950 text-white shadow-e4">
          <span aria-hidden="true" className={cx("absolute inset-0 opacity-70", linkState === "connected" ? "bg-[radial-gradient(34rem_16rem_at_50%_30%,#12605f_0%,transparent_70%)]" : linkState === "trouble" ? "bg-[radial-gradient(34rem_16rem_at_50%_30%,#7a3a2a_0%,transparent_70%)]" : linkState === "waiting" ? "bg-[radial-gradient(34rem_16rem_at_50%_30%,#6b4a10_0%,transparent_70%)]" : "bg-navy-900")} />
          <div className="relative px-5 pb-6 pt-7 sm:px-8">
            <CableScene state={linkState} className="mx-auto block w-full max-w-2xl" />
            <div className="mx-auto mt-3 grid max-w-2xl grid-cols-2 gap-4 text-center text-sm">
              <p className="min-w-0">
                <span className="block text-[0.8125rem] text-graphite-300">Store address</span>
                <span className="block break-all font-semibold">{connection?.siteUrl ?? store.websiteUrl ?? "—"}</span>
              </p>
              <p className="min-w-0">
                <span className="block text-[0.8125rem] text-graphite-300">DigiTechzo store</span>
                <span className="block break-words font-semibold">{store.name}</span>
              </p>
            </div>
            <p className="mx-auto mt-6 max-w-xl text-balance text-center text-xl font-bold leading-7 tracking-[-0.02em]">{meta.hint}</p>
          </div>
          <div className="relative flex flex-col gap-5 rounded-t-[var(--radius-panel)] bg-white px-5 py-6 text-graphite-900 sm:px-8 [&_:focus-visible]:outline-accent-600">
            {connection?.lastTestOk === false && connection.lastTestMessage && (
              <div className="rounded-[var(--radius-card)] bg-warning-50 px-4 py-3 text-sm text-warning-700" role="status" data-testid="last-test-problem">
                <div className="font-semibold">Last test failed</div>
                <div className="mt-0.5">{connection.lastTestMessage}</div>
                {connection.lastTestReason && FAILURE_HELP[connection.lastTestReason] && <div className="mt-1">{FAILURE_HELP[connection.lastTestReason]}</div>}
              </div>
            )}
            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <dl className="grid flex-1 grid-cols-2 gap-4 lg:grid-cols-4">
                <KeyValue label="Last connection test">
                  {connection?.lastTestAt ? (
                    <span title={formatDateTime(connection.lastTestAt)}>
                      {connection.lastTestOk ? "Passed" : "Failed"}, {formatRelative(connection.lastTestAt, now)}
                    </span>
                  ) : (
                    "Not run yet"
                  )}
                </KeyValue>
                <KeyValue label="Connected since">{integration.connectedAt ? formatDateTime(integration.connectedAt) : "—"}</KeyValue>
                <KeyValue label="Store currency">{connection?.currency ?? "Not reported"}</KeyValue>
                <KeyValue label="As of">{formatDateTime(now)}</KeyValue>
              </dl>
              {manage && !disconnected && credentials.hasRestKeys && <TestConnectionForm storeId={storeId} />}
            </div>
          </div>
        </section>

        {/* Keys */}
        <Panel hue="marigold" scene="settings" side title="REST API keys" note="They let DigiTechzo read your store.">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-graphite-700" data-testid="key-hint">
              {credentials.hasRestKeys
                ? `Consumer key ending in ${credentials.keyHint || "(hidden)"}, saved ${credentials.restSavedAt ? formatDateTime(credentials.restSavedAt) : ""}. The secret is stored encrypted and is never shown.`
                : "No keys are saved."}
            </p>
            {manage ? (
              <>
                <CredentialsForm storeId={storeId} siteUrl={connection?.siteUrl ?? store.websiteUrl ?? ""} reconnect={disconnected || !credentials.hasRestKeys} siteId={integration.publicSiteId} baseUrl={baseUrl} />
                {credentials.hasRestKeys && !disconnected && <RemoveKeysForm storeId={storeId} />}
              </>
            ) : (
              <p className="text-sm text-graphite-500">Only owners and admins can change keys.</p>
            )}
          </div>
        </Panel>

        {/* Import */}
        <Panel
          hue="coral"
          scene="products"
          side
          title={
            <>
              Import
              {latestImport && (
                <span data-testid="import-status" className="text-base font-normal tracking-normal">
                  <StatusBadge meta={operationStatusMeta[latestImport.status]} />
                </span>
              )}
            </>
          }
          note="Copies products and recent orders here, read-only."
        >
          <div className="flex flex-col gap-4">
            {!latestImport ? (
              <p className="text-sm text-graphite-700">
                No import yet. The import reads categories, products (up to {IMPORT_LIMITS.maxPages.products * 50}), their variations and orders from the last{" "}
                {IMPORT_LIMITS.recentOrderDays} days.
              </p>
            ) : (
              <>
                <dl className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="import-counts">
                  {(
                    [
                      ["Categories", p?.counts.categories],
                      ["Products", p?.counts.products],
                      ["Variations", p?.counts.variations],
                      ["Orders (30 days)", p?.counts.orders],
                    ] as const
                  ).map(([label, n]) => (
                    <div key={label} className="flex flex-col-reverse rounded-[var(--radius-card)] bg-hue-soft px-4 py-3">
                      <dt className="text-[0.8125rem] font-medium text-graphite-700">{label}</dt>
                      <dd className="text-3xl font-bold leading-9 tracking-[-0.04em] text-hue-ink tabular">{n ?? 0}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-sm text-graphite-700">
                  {importActive
                    ? latestImport.status === "queued" && latestImport.runAfter > now
                      ? `Waiting to retry at ${formatDateTime(latestImport.runAfter)}. Current step: ${IMPORT_PHASE_LABEL[p?.phase ?? "categories"]}.`
                      : `Current step: ${IMPORT_PHASE_LABEL[p?.phase ?? "categories"]}. The background worker continues the import when it is running; you can also press Continue import.`
                    : `Started ${formatDateTime(latestImport.createdAt)}${latestImport.finishedAt ? `, ended ${formatDateTime(latestImport.finishedAt)}` : ""}.`}
                </p>
                {latestImport.errorSummary && (
                  <p className="text-sm text-warning-700" data-testid="import-summary">
                    {latestImport.errorSummary}
                  </p>
                )}
                {p && p.errors.length > 0 && (
                  <details className="rounded-md border border-graphite-200">
                    <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Problems recorded ({p.errors.length})</summary>
                    <ul className="list-disc space-y-1 border-t border-graphite-200 py-2 pl-8 pr-3 text-sm text-graphite-700" data-testid="import-errors">
                      {p.errors.map((e, i) => (
                        <li key={i}>
                          {IMPORT_PHASE_LABEL[e.phase]}, page {e.page}: {e.message}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
            {sync ? (
              <ImportControls storeId={storeId} canStart={integration.status === "connected" && !importActive} canContinue={!!importActive} />
            ) : (
              <p className="text-sm text-graphite-500">Your role cannot start imports.</p>
            )}
            {sync && integration.status !== "connected" && !importActive && (
              <p className="text-sm text-graphite-500">Import is available after a successful connection test.</p>
            )}
          </div>
        </Panel>

        {/* Webhooks */}
        {!disconnected && (
          <Panel
            hue="sky"
            scene="delivery"
            side
            title="Webhooks (live updates)"
            note={<span data-testid="last-webhook">{connection?.lastWebhookAt ? `Last delivery ${formatRelative(connection.lastWebhookAt, now)}` : "No delivery received yet"}</span>}
          >
            <div className="flex flex-col gap-4">
              <p className="text-sm text-graphite-700">
                {credentials.hasWebhookSecret
                  ? `Webhook secret issued ${connection?.webhookSecretIssuedAt ? formatDateTime(connection.webhookSecretIssuedAt) : ""}. It cannot be shown again; issue a new one if you lost it.`
                  : "No webhook secret is set."}
              </p>
              {manage ? (
                <RotateWebhookSecretForm storeId={storeId} siteId={integration.publicSiteId} baseUrl={baseUrl} issued={credentials.hasWebhookSecret} />
              ) : null}
              {overview.recentDeliveries.length > 0 && (
                <ul className="grid gap-2" data-testid="deliveries">
                  {overview.recentDeliveries.map((d, i) => (
                    <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-graphite-50 px-4 py-2.5 text-sm">
                      <span className="font-mono text-xs">{d.topic}</span>
                      <span className="text-xs text-graphite-700">
                        {d.outcome === "processed" ? "Applied" : d.outcome === "ignored" ? "Not used" : `Rejected: ${d.detail ?? ""}`} · {formatRelative(d.receivedAt, now)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>
        )}

        {/* Imported data */}
        <Panel
          hue="violet"
          scene="orders"
          title="Imported data"
          note={
            <span data-testid="source-label" className="font-medium">
              From WooCommerce · read-only
            </span>
          }
        >
          {!canData ? (
            <p className="text-sm text-graphite-700">Your role cannot view imported data.</p>
          ) : mirrorCounts.products + mirrorCounts.orders + mirrorCounts.categories === 0 ? (
            <div>
              <EmptyState title="Nothing imported yet" body="Run the import to see your WooCommerce products and recent orders here. Edit them in WooCommerce." />
            </div>
          ) : (
            <div className="-mx-5 flex flex-col gap-4 sm:-mx-6">
              <p className="px-5 text-sm text-graphite-700" data-testid="mirror-counts">
                {mirrorCounts.products} products, {mirrorCounts.variations} variations, {mirrorCounts.categories} categories, {mirrorCounts.orders} orders. Change
                these in WooCommerce; updates arrive through webhooks or the next import.
              </p>
              {products.length > 0 && (
                <TableWrap>
                  <table className={tableClass} data-testid="imported-products">
                    <caption className="px-4 pb-2 text-left text-xs font-medium text-graphite-500">Latest products</caption>
                    <thead className={theadClass}>
                      <tr>
                        <th scope="col" className={thClass}>Product</th>
                        <th scope="col" className={`${thClass} hidden sm:table-cell`}>SKU</th>
                        <th scope="col" className={thClass}>Price</th>
                        <th scope="col" className={`${thClass} hidden sm:table-cell`}>Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-graphite-200">
                      {products.map((r) => (
                        <tr key={r.id}>
                          <td className={tdClass}>
                            <span className={r.deletedAt ? "line-through" : undefined}>{r.name}</span>
                            {r.deletedAt && <span className="ml-2 text-xs text-graphite-500">Deleted in WooCommerce</span>}
                          </td>
                          <td className={`${tdClass} hidden font-mono text-xs sm:table-cell`}>{r.sku || "—"}</td>
                          <td className={`${tdClass} whitespace-nowrap`}>{r.price ? `${r.price} ${currency}`.trim() : "—"}</td>
                          <td className={`${tdClass} hidden sm:table-cell`}>{r.stockStatus ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
              {orders.length > 0 && (
                <TableWrap>
                  <table className={tableClass} data-testid="imported-orders">
                    <caption className="px-4 pb-2 text-left text-xs font-medium text-graphite-500">Latest orders</caption>
                    <thead className={theadClass}>
                      <tr>
                        <th scope="col" className={thClass}>Order</th>
                        <th scope="col" className={thClass}>Status</th>
                        <th scope="col" className={thClass}>Total</th>
                        <th scope="col" className={`${thClass} hidden sm:table-cell`}>Placed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-graphite-200">
                      {orders.map((o) => (
                        <tr key={o.id}>
                          <td className={tdClass}>#{o.number}</td>
                          <td className={tdClass}>{o.status}</td>
                          <td className={`${tdClass} whitespace-nowrap`}>{o.total ? `${o.total} ${o.currency ?? ""}`.trim() : "—"}</td>
                          <td className={`${tdClass} hidden whitespace-nowrap sm:table-cell`}>{o.externalCreatedAt ? formatDateTime(o.externalCreatedAt) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
            </div>
          )}
        </Panel>

        {/* Disconnect */}
        {manage && !disconnected && (
          <section aria-label="Disconnect" className="rounded-[var(--radius-panel)] border-2 border-dashed border-graphite-300 p-5 sm:p-6">
            <h2 className="mb-3 text-lg font-bold tracking-[-0.02em] text-navy-900">Unplug this store</h2>
            <DisconnectForm storeId={storeId} />
          </section>
        )}
      </div>
    </>
  );
}
