import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore, loadPublishReadiness, publishBlockers } from "@/server/modules/stores";
import { instructionsFor, listDomains } from "@/server/modules/domains";
import { isDomainError } from "@/server/modules/errors";
import { Alert, ButtonLink, Disclosure, EmptyState, KeyValue, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
import { Panel } from "@/components/studio/panel";
import { BrowserFrame, ShopFront } from "@/components/studio/scenes";
import { CopyButton } from "@/components/copy-button";
import { MAIN_ADDRESS_AFTER_CERTIFICATE_COPY, domainHealth, domainStatusMeta } from "@/lib/domain-health";
import { hostnameDisplay } from "@/lib/hostname";
import { formatDateTime } from "@/lib/format";
import { storeStatusMeta } from "@/lib/status";
import { storeOrigin } from "@/lib/storefront-routing";
import { getAppUrl } from "@/lib/app-url";
import { PublishForm } from "../publish-form";
import { AddDomainForm, PrimaryForm, RemoveForm, UnpublishForm, VerifyForm } from "./domain-forms";

export const metadata = { title: "Domains and publishing" };

function RecordRow({ label, type, name, value }: { label: string; type: string; name: string; value: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-hue-soft p-4" data-testid="dns-record">
      <div className="text-sm font-bold text-navy-900">{label}</div>
      <dl className="grid gap-2 sm:grid-cols-[5rem_1fr]">
        <KeyValue label="Type">{type}</KeyValue>
        <KeyValue label="Name / host"><span className="break-all font-mono text-xs">{name}</span></KeyValue>
        <KeyValue label="Value"><span className="break-all font-mono text-xs">{value}</span></KeyValue>
      </dl>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={name} label="Copy name" />
        <CopyButton text={value} label="Copy value" />
      </div>
    </div>
  );
}

export default async function DomainsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Domains" }];
  const back = <ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>;

  if (store.mode !== "native") {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Domains and publishing" />
        <EmptyState title="Connected stores keep their own website" body="Your website and its domain stay with you. DigiTechzo does not host or change it." action={back} />
      </>
    );
  }
  if (!can(ctx.role, "storefront.manage")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Domains and publishing" />
        <EmptyState title="You do not have access to this page" body="Ask your workspace owner or an admin to change your role." action={back} />
      </>
    );
  }

  const canManage = can(ctx.role, "domain.manage");
  const canPublish = can(ctx.role, "store.publish");
  const listing = await listDomains(db, ctx, store.id);
  const live = store.status === "active";
  const slug = store.slug ?? "";
  const platformUrl = storeOrigin(slug, process.env.STORE_ROOT_DOMAIN ?? "") ?? `${getAppUrl()}/s/${slug}`;
  const readiness = live ? null : await loadPublishReadiness(db, ctx.tenantId, store.id);
  const blockers = readiness ? publishBlockers(store, readiness.catalogReady, readiness).map((b) => b.title) : [];

  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Domains and publishing"
        description="Decide whether shoppers can see your store and which web addresses reach it."
        actions={
          <>
            <ButtonLink href={`/app/stores/${store.id}/preview`} target="_blank" rel="noopener" variant="secondary" data-testid="preview-store">
              <Icon name="preview" size="sm" /> Preview store
            </ButtonLink>
            {live && (
              <ButtonLink href={`/s/${slug}`} target="_blank" rel="noopener" variant="secondary" data-testid="open-store">
                <Icon name="external" size="sm" /> Open public store
              </ButtonLink>
            )}
          </>
        }
      />
      <div className="flex flex-col gap-6">
        <section className="hue-sky rounded-[var(--radius-panel)] bg-hue-soft p-4 sm:p-6">
          <div className="grid items-center gap-6 lg:grid-cols-[1.25fr_1fr]">
            <BrowserFrame
              address={
                <span className="flex items-center gap-2">
                  <Icon name="globe" size="sm" className="shrink-0 text-hue-ink" />
                  <span className="min-w-0 break-all font-mono text-xs" data-testid="platform-address">{platformUrl}</span>
                </span>
              }
            >
              <div className={`flex justify-center px-4 pt-5 ${live ? "bg-white" : "bg-graphite-100"}`}>
                <ShopFront state={live ? "open" : "closed"} className="w-full max-w-xs" />
              </div>
            </BrowserFrame>
            <div className="flex flex-col gap-4">
              <h2 className="sr-only">Publishing</h2>
              <div data-testid="publish-state">
                <StatusBadge meta={live ? { ...storeStatusMeta.active, label: "Published" } : store.status === "paused" ? { ...storeStatusMeta.paused, label: "Unpublished" } : storeStatusMeta[store.status]} />
                <p className="mt-2 text-[1.75rem] font-bold leading-8 tracking-[-0.035em] text-navy-900">{live ? "Shoppers can see your store." : "Shoppers see “not open yet”."}</p>
                {!live && <p className="mt-1 text-sm text-graphite-700">Search engines are told not to index it.</p>}
              </div>
              {!canPublish ? (
                <p className="text-sm text-graphite-700">Your role cannot publish or unpublish. Ask your workspace owner or an admin.</p>
              ) : live ? (
                <UnpublishForm storeId={store.id} />
              ) : (
                <PublishForm storeId={store.id} blockers={blockers} canPublish={canPublish} />
              )}
              <div className="flex flex-col gap-2 border-t border-navy-900/10 pt-4">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-navy-900">
                  Your store address
                  {listing.platformIsPrimary && <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-hue-ink">Main address</span>}
                </p>
                <p className="text-sm text-graphite-700">This address is always available and needs no DNS setup.</p>
                {listing.primaryWaitingForCertificate && <p className="text-sm text-graphite-700" data-testid="main-address-pending">{MAIN_ADDRESS_AFTER_CERTIFICATE_COPY}</p>}
                {!listing.platformIsPrimary && canManage && <PrimaryForm storeId={store.id} domainId="platform" label="Use this as the main address" />}
              </div>
            </div>
          </div>
        </section>

        <Panel hue="violet" scene="globe" title="Your own domain" note="Bring a name you own. Three stops and visitors arrive.">
          <div className="flex flex-col gap-5">
            <Alert tone="info">
              A domain counts as connected only after its DNS ownership record is found. SSL is issued by the hosting provider; not verified yet. Until a certificate is confirmed, no domain is shown as live.
            </Alert>
            {listing.domains.length === 0 && <EmptyState title="No custom domain yet" body="Add a domain you own, such as shop.example.com, to use it for your store." icon="integrations" />}
            {listing.domains.map((d) => {
              const health = domainHealth(d);
              const ins = instructionsFor(d);
              const shown = hostnameDisplay(d.hostname);
              return (
                <div key={d.id} className="flex flex-col gap-4 rounded-[1.5rem] bg-graphite-50 p-4 sm:p-5" data-testid="domain-row" data-hostname={d.hostname}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-all text-2xl font-bold leading-7 tracking-[-0.03em] text-navy-900">{shown.isIdn ? shown.unicode : d.hostname}</span>
                    <StatusBadge meta={domainStatusMeta(d)} />
                    {d.isPrimary && d.dnsStatus === "verified" && d.sslStatus === "active" && <span className="rounded-full bg-hue-soft px-2.5 py-1 text-xs font-semibold text-hue-ink">Main address</span>}
                    {d.isPrimary && d.dnsStatus === "verified" && d.sslStatus !== "active" && <span className="rounded-full bg-hue-soft px-2.5 py-1 text-xs font-semibold text-hue-ink">Chosen as main address</span>}
                  </div>
                  <Route dns={d.dnsStatus} ssl={d.sslStatus} />
                  {shown.isIdn && (
                    <p className="text-xs text-graphite-700" data-testid="idn-forms">
                      International name. Written out: <span className="break-all font-mono">{shown.punycode}</span>. Check that this is exactly the domain you own.
                    </p>
                  )}
                  {d.isPrimary && d.dnsStatus === "verified" && d.sslStatus !== "active" && <p className="text-sm text-graphite-700">{MAIN_ADDRESS_AFTER_CERTIFICATE_COPY}</p>}
                  <p className="rounded-2xl bg-hue-soft px-4 py-3 text-sm font-medium text-navy-900" data-testid="domain-next-step">{health.nextStep}</p>
                  <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <KeyValue label="DNS ownership">{d.dnsStatus === "verified" ? "Verified" : d.dnsStatus === "failed" ? "Does not match" : d.dnsStatus === "pending" ? "Not found yet" : "Not checked"}</KeyValue>
                    <KeyValue label="SSL certificate">{d.sslStatus === "active" ? "Active" : d.sslStatus === "failed" ? "Failed" : "Not verified yet"}</KeyValue>
                    <KeyValue label="Last verified">{d.lastVerifiedAt ? formatDateTime(d.lastVerifiedAt, store.timezone) : "Never"}</KeyValue>
                    <KeyValue label="Last checked">{d.lastCheckedAt ? formatDateTime(d.lastCheckedAt, store.timezone) : "Never"}</KeyValue>
                    {d.lastError && d.dnsStatus !== "verified" && <KeyValue label="Last result">{d.lastError}</KeyValue>}
                  </dl>
                  {!d.expired && (
                  <Disclosure summary="DNS records to add">
                    <div className="flex flex-col gap-3">
                      <p>Add these at the company where you bought the domain. Changes can take from a few minutes to a day to spread.</p>
                      <RecordRow label="1. Proves you own the domain" type={ins.ownership.type} name={ins.ownership.name} value={ins.ownership.value} />
                      {ins.routing.configured ? (
                        <>
                          <RecordRow label="2. Sends visitors to your store" type={ins.routing.record.type} name={ins.routing.record.name} value={ins.routing.record.value} />
                          <p className="text-xs text-graphite-500">{ins.routing.note}</p>
                        </>
                      ) : (
                        <Alert tone="warning" title="Routing address: not configured">{ins.routing.note}</Alert>
                      )}
                      <p className="text-xs text-graphite-500">{ins.sslNote}</p>
                    </div>
                  </Disclosure>
                  )}
                  {canManage ? (
                    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start">
                      {!d.expired && <VerifyForm storeId={store.id} domainId={d.id} />}
                      {d.dnsStatus === "verified" && !d.isPrimary && <PrimaryForm storeId={store.id} domainId={d.id} label="Make main address" />}
                      <RemoveForm storeId={store.id} domainId={d.id} hostname={d.hostname} />
                    </div>
                  ) : null}
                </div>
              );
            })}
            {canManage ? (
              <AddDomainForm storeId={store.id} />
            ) : (
              <p className="text-sm text-graphite-700">Only workspace owners and admins can add or change domains.</p>
            )}
          </div>
        </Panel>
      </div>
    </>
  );
}

/** The route a visitor takes. A stop is lit only from the saved DNS and certificate status. */
function Route({ dns, ssl }: { dns: string; ssl: string }) {
  const stops = [
    { label: "Name added", state: "done" },
    { label: "Ownership", state: dns === "verified" ? "done" : dns === "failed" ? "bad" : "todo" },
    { label: "Certificate", state: ssl === "active" ? "done" : ssl === "failed" ? "bad" : "todo" },
    { label: "Your store", state: dns === "verified" && ssl === "active" ? "done" : "todo" },
  ];
  const icons = { done: "check", bad: "close", todo: "pending" } as const;
  return (
    <ol className="grid grid-cols-4" aria-hidden="true">
      {stops.map((x, i) => (
        <li key={x.label} className="relative flex flex-col items-center gap-1.5 text-center">
          {i > 0 && (
            <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="absolute right-1/2 top-5 h-2 w-full">
              <path d="M22 4h56" stroke={x.state === "done" ? "var(--h)" : "#c9ced6"} strokeWidth="4" strokeLinecap="round" strokeDasharray="1 9" vectorEffect="non-scaling-stroke" className={x.state === "done" ? "animate-dash" : undefined} />
            </svg>
          )}
          <span className={`relative flex h-12 w-12 items-center justify-center rounded-full ${x.state === "done" ? "animate-pop bg-hue text-navy-900" : x.state === "bad" ? "bg-danger-50 text-danger-700" : "bg-graphite-100 text-graphite-600"}`}>
            <Icon name={icons[x.state as keyof typeof icons]} />
          </span>
          <span className="text-xs font-semibold leading-4 text-graphite-700">{x.label}</span>
        </li>
      ))}
    </ol>
  );
}
