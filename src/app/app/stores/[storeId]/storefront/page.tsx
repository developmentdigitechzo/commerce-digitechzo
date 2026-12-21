import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getStorefrontAdminView } from "@/server/modules/storefront-admin";
import { TEMPLATE_MARKER } from "@/server/modules/store-template";
import { isDomainError } from "@/server/modules/errors";
import { Alert, ButtonLink, Card, Disclosure, EmptyState, KeyValue, PageHeader, SectionTitle } from "@/components/ui";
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

  const view = await getStorefrontAdminView(db, ctx, store.id);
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
      <div className="flex flex-col gap-5">
        <Card>
          <dl className="grid gap-4 px-4 py-4 sm:grid-cols-3">
            <KeyValue label="Public address">
              <span className="font-mono text-xs" data-testid="public-address">{hostUrl ?? `/s/${slug}`}</span>
            </KeyValue>
            <KeyValue label="Status">{live ? "Published: shoppers can see it" : "Draft: shoppers see “not open yet”"}</KeyValue>
            <KeyValue label="Products shoppers can see">
              <span data-testid="visible-products">{view.visibleProducts}</span> of {view.activeProducts} active
            </KeyValue>
          </dl>
          {view.activeProducts > view.visibleProducts && (
            <div className="border-t border-graphite-200 px-4 py-3">
              <Alert tone="info">A product appears in the store only when it is active and has at least one variant with a price.</Alert>
            </div>
          )}
        </Card>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="storefront">Look and home page</SectionTitle>
          </div>
          <div className="px-4 py-4">
            <ThemeForm
              storeId={store.id}
              preset={view.theme.preset}
              tagline={view.theme.tagline}
              announcement={view.theme.announcement}
              sections={view.theme.sections}
            />
          </div>
        </Card>

        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="orders">Store pages</SectionTitle>
          </div>
          <div className="flex flex-col gap-3 px-4 py-4">
            <p className="text-sm text-graphite-700">
              Pages start as placeholders and stay unpublished. Replace the text with your own, have it reviewed by your own advisor, then publish. DigiTechzo does not provide legal advice.
            </p>
            {view.pages.length === 0 ? (
              <Alert tone="info">No pages yet. Use “Restore missing defaults” below.</Alert>
            ) : (
              view.pages.map((p) => {
                const template = p.body.includes(TEMPLATE_MARKER);
                return (
                  <Disclosure
                    key={p.id}
                    summary={
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span>{p.title}</span>
                        <span className="text-xs font-normal text-graphite-500">
                          {p.published ? "Published" : template ? "Placeholder text, not published" : "Not published"}
                        </span>
                      </span>
                    }
                  >
                    <PageForm storeId={store.id} pageId={p.id} title={p.title} body={p.body} published={p.published} />
                  </Disclosure>
                );
              })
            )}
          </div>
        </Card>

        <Disclosure summary="Template defaults">
          <p className="mb-3">Re-adds any default categories (New arrivals, Featured, Sale), pages or settings that are missing. Anything you changed or archived is never overwritten.</p>
          <DefaultsForm storeId={store.id} />
        </Disclosure>
      </div>
    </>
  );
}
