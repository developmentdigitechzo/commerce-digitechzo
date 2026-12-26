import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getStorefrontAdminView } from "@/server/modules/storefront-admin";
import { TEMPLATE_MARKER } from "@/server/modules/store-template";
import { getPublishedHome } from "@/server/modules/home-design";
import { isDomainError } from "@/server/modules/errors";
import { Alert, ButtonLink, Disclosure, EmptyState, PageHeader } from "@/components/ui";
import { Panel } from "@/components/studio/panel";
import { ShopFront } from "@/components/studio/scenes";
import { Icon } from "@/components/icons";
import { storeOrigin } from "@/lib/storefront-routing";
import { PageForm } from "./page-form";
import { ThemeForm } from "./theme-form";
import { DefaultsForm } from "./defaults-form";

export const metadata = { title: "Storefront" };

export default async function StorefrontAdminPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Storefront" }];

  if (store.mode !== "native") {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Storefront" />
        <EmptyState title="Connected stores keep their own website" body="Your storefront is your existing website. DigiTechzo does not host or change it." action={<ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>} />
      </>
    );
  }
  if (!can(ctx.role, "storefront.manage")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Storefront" />
        <EmptyState title="You do not have access to storefront settings" body="Ask your workspace owner or an admin to change your role." action={<ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>} />
      </>
    );
  }

  const [view, design] = await Promise.all([getStorefrontAdminView(db, ctx, store.id), getPublishedHome(db, store)]);
  const slug = store.slug ?? "";
  const hostUrl = storeOrigin(slug, process.env.STORE_ROOT_DOMAIN ?? "");
  const live = store.status === "active";
  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Storefront"
        actions={
          <>
            {can(ctx.role, "storefront.design") && (
              <ButtonLink href={`/app/stores/${store.id}/design`} variant="secondary" data-testid="design-link">
                <Icon name="storefront" size="sm" /> Homepage design
              </ButtonLink>
            )}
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
        <section className="hue-pink overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2 lg:grid lg:grid-cols-[1.15fr_1fr]">
          <div className={`relative flex items-end justify-center overflow-hidden px-6 pt-6 ${live ? "bg-hue-soft" : "bg-graphite-100"}`}>
            <span aria-hidden="true" className={`absolute -bottom-32 left-1/2 h-72 w-[130%] -translate-x-1/2 rounded-[50%] ${live ? "bg-hue opacity-30" : "bg-graphite-300 opacity-50"}`} />
            <ShopFront state={live ? "open" : "closed"} className="relative w-full max-w-sm" />
          </div>
          <div className="flex flex-col justify-center gap-5 p-6 sm:p-7">
            <dl className="grid gap-4">
              <div>
                <dt className="text-[0.8125rem] font-medium text-graphite-600">Status</dt>
                <dd className="mt-0.5 text-2xl font-bold leading-7 tracking-[-0.03em] text-navy-900">{live ? "Published: shoppers can see it" : "Draft: shoppers see “not open yet”"}</dd>
              </div>
              <div>
                <dt className="text-[0.8125rem] font-medium text-graphite-600">Public address</dt>
                <dd className="mt-1 inline-flex max-w-full items-center gap-2 rounded-full bg-graphite-100 px-3.5 py-2 font-mono text-[0.8125rem] text-navy-900">
                  <Icon name="globe" size="sm" className="shrink-0 text-hue-ink" />
                  <span className="min-w-0 break-all" data-testid="public-address">{hostUrl ?? `/s/${slug}`}</span>
                </dd>
              </div>
              <div>
                <dt className="text-[0.8125rem] font-medium text-graphite-600">Products shoppers can see</dt>
                <dd className="mt-0.5 text-base text-graphite-700">
                  <span className="text-4xl font-bold leading-none tracking-[-0.05em] text-hue-ink tabular" data-testid="visible-products">{view.visibleProducts}</span> of {view.activeProducts} active
                </dd>
              </div>
            </dl>
            {view.activeProducts > view.visibleProducts && <Alert tone="info">A product appears in the store only when it is active and has at least one variant with a price.</Alert>}
          </div>
        </section>

        <ThemeForm
          storeId={store.id}
          storeName={store.name}
          preset={view.theme.preset}
          tagline={view.theme.tagline}
          announcement={view.theme.announcement}
          sections={view.theme.sections}
          designLive={design !== null}
        />

        <Panel hue="violet" scene="writing" title="Store pages" note="Pages start as placeholders and stay unpublished. Replace the text with your own, have it reviewed by your own advisor, then publish. DigiTechzo does not provide legal advice.">
          {view.pages.length === 0 ? (
            <Alert tone="info">No pages yet. Use “Restore missing defaults” below.</Alert>
          ) : (
            <div className="grid gap-3">
              {view.pages.map((p) => {
                const template = p.body.includes(TEMPLATE_MARKER);
                return (
                  <Disclosure
                    key={p.id}
                    className="!rounded-[var(--radius-card)] shadow-e1 open:shadow-e3"
                    summary={
                      <span className="flex items-center gap-3 py-2.5">
                        <span aria-hidden="true" className={`relative flex h-12 w-10 shrink-0 flex-col justify-end gap-1 rounded-lg rounded-tr-2xl p-2 ${p.published ? "bg-hue" : "bg-hue-soft ring-1 ring-inset ring-hue"}`}>
                          <span className={`h-1 w-full rounded-full ${p.published ? "bg-white" : "bg-hue"}`} />
                          <span className={`h-1 w-2/3 rounded-full ${p.published ? "bg-white" : "bg-hue"}`} />
                        </span>
                        <span className="flex flex-col">
                          <span className="text-base font-bold tracking-[-0.01em] text-navy-900">{p.title}</span>
                          <span className={`text-[0.8125rem] font-medium ${p.published ? "text-success-700" : "text-graphite-600"}`}>
                            {p.published ? "Published" : template ? "Placeholder text, not published" : "Not published"}
                          </span>
                        </span>
                      </span>
                    }
                  >
                    <PageForm storeId={store.id} pageId={p.id} title={p.title} body={p.body} published={p.published} />
                  </Disclosure>
                );
              })}
            </div>
          )}
        </Panel>

        <Disclosure summary="Template defaults">
          <p className="mb-3">Re-adds any default categories (New arrivals, Featured, Sale), pages or settings that are missing. Anything you changed or archived is never overwritten.</p>
          <DefaultsForm storeId={store.id} />
        </Disclosure>
      </div>
    </>
  );
}
