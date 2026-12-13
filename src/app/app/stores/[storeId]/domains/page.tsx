import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore, loadPublishReadiness, publishBlockers } from "@/server/modules/stores";
import { instructionsFor, listDomains } from "@/server/modules/domains";
import { isDomainError } from "@/server/modules/errors";
import { Alert, ButtonLink, Card, Disclosure, EmptyState, KeyValue, PageHeader, SectionTitle } from "@/components/ui";
import { Icon } from "@/components/icons";
import { StatusBadge } from "@/components/status-badge";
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
    <div className="flex flex-col gap-2 rounded-md border border-graphite-200 bg-graphite-50 p-3" data-testid="dns-record">
      <div className="text-xs font-medium text-graphite-500">{label}</div>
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
      <div className="flex flex-col gap-5">
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="stores">Publishing</SectionTitle>
          </div>
          <div className="flex flex-col gap-3 px-4 py-4">
            <div className="flex flex-wrap items-center gap-2" data-testid="publish-state">
              <StatusBadge meta={live ? { ...storeStatusMeta.active, label: "Published" } : store.status === "paused" ? { ...storeStatusMeta.paused, label: "Unpublished" } : storeStatusMeta[store.status]} />
              <span className="text-sm text-graphite-700">{live ? "Shoppers can see your store." : "Shoppers see “not open yet”. Search engines are told not to index it."}</span>
            </div>
            {!canPublish ? (
              <p className="text-sm text-graphite-700">Your role cannot publish or unpublish. Ask your workspace owner or an admin.</p>
            ) : live ? (
              <UnpublishForm storeId={store.id} />
            ) : (
              <PublishForm storeId={store.id} blockers={blockers} canPublish={canPublish} />
            )}
          </div>
        </Card>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="storefront">Your store address</SectionTitle>
          </div>
          <div className="flex flex-col gap-2 px-4 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="break-all font-mono text-sm" data-testid="platform-address">{platformUrl}</span>
              {listing.platformIsPrimary && <span className="rounded-md border border-graphite-200 bg-graphite-100 px-2 py-0.5 text-xs font-medium text-graphite-700">Main address</span>}
            </div>
            <p className="text-sm text-graphite-700">This address is always available and needs no DNS setup.</p>
            {listing.primaryWaitingForCertificate && <p className="text-sm text-graphite-700" data-testid="main-address-pending">{MAIN_ADDRESS_AFTER_CERTIFICATE_COPY}</p>}
            {!listing.platformIsPrimary && canManage && <PrimaryForm storeId={store.id} domainId="platform" label="Use this as the main address" />}
          </div>
        </Card>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="integrations">Your own domain</SectionTitle>
          </div>
          <div className="flex flex-col gap-4 px-4 py-4">
            <Alert tone="info">
              A domain counts as connected only after its DNS ownership record is found. SSL is issued by the hosting provider; not verified yet. Until a certificate is confirmed, no domain is shown as live.
            </Alert>
            {listing.domains.length === 0 && <EmptyState title="No custom domain yet" body="Add a domain you own, such as shop.example.com, to use it for your store." icon="integrations" />}
            {listing.domains.map((d) => {
              const health = domainHealth(d);
              const ins = instructionsFor(d);
              const shown = hostnameDisplay(d.hostname);
              return (
                <div key={d.id} className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-graphite-200 p-3 sm:p-4" data-testid="domain-row" data-hostname={d.hostname}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-all text-base font-semibold text-navy-900">{shown.isIdn ? shown.unicode : d.hostname}</span>
                    <StatusBadge meta={domainStatusMeta(d)} />
                    {d.isPrimary && d.dnsStatus === "verified" && d.sslStatus === "active" && <span className="rounded-md border border-graphite-200 bg-graphite-100 px-2 py-0.5 text-xs font-medium text-graphite-700">Main address</span>}
                    {d.isPrimary && d.dnsStatus === "verified" && d.sslStatus !== "active" && <span className="rounded-md border border-graphite-200 bg-graphite-100 px-2 py-0.5 text-xs font-medium text-graphite-700">Chosen as main address</span>}
                  </div>
                  {shown.isIdn && (
                    <p className="text-xs text-graphite-700" data-testid="idn-forms">
                      International name. Written out: <span className="break-all font-mono">{shown.punycode}</span>. Check that this is exactly the domain you own.
                    </p>
                  )}
                  {d.isPrimary && d.dnsStatus === "verified" && d.sslStatus !== "active" && <p className="text-sm text-graphite-700">{MAIN_ADDRESS_AFTER_CERTIFICATE_COPY}</p>}
                  <p className="text-sm text-graphite-700" data-testid="domain-next-step">{health.nextStep}</p>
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
        </Card>
      </div>
    </>
  );
}
