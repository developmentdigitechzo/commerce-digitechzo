import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getHomeDesignAdminView } from "@/server/modules/home-design";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, Card, Disclosure, EmptyState, PageHeader, SectionTitle } from "@/components/ui";
import { Icon } from "@/components/icons";
import { DesignEditor } from "./design-editor";
import { PackChooser } from "./pack-chooser";
import { toPackCards } from "./pack-cards";
import { S } from "./strings";

export const metadata = { title: "Homepage design" };

export default async function HomeDesignPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Storefront", href: `/app/stores/${store.id}/storefront` }, { label: S.title }];
  const back = <ButtonLink href={`/app/stores/${store.id}`} variant="secondary">{S.backToStore}</ButtonLink>;
  if (store.mode !== "native") {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title={S.title} />
        <EmptyState title={S.connectedTitle} body={S.connectedBody} action={back} />
      </>
    );
  }
  if (!can(ctx.role, "storefront.design")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title={S.title} />
        <EmptyState title={S.forbiddenTitle} body={S.forbiddenBody} action={back} />
      </>
    );
  }

  const view = await getHomeDesignAdminView(db, ctx, store.id);
  const cards = toPackCards(view.packs);
  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title={S.title}
        description={S.intro}
        actions={
          <ButtonLink href={`/app/stores/${store.id}/preview`} target="_blank" rel="noopener" variant="secondary" data-testid="open-full-preview">
            <Icon name="preview" size="sm" /> {S.preview}
          </ButtonLink>
        }
      />
      {!view.draft || !view.pack ? (
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="storefront">{S.packTitle}</SectionTitle>
          </div>
          <div className="flex flex-col gap-3 px-4 py-4">
            <p className="text-sm text-graphite-700">{S.packIntro}</p>
            <PackChooser storeId={store.id} packs={cards} suggestedId={view.suggestedPackId} replacing={false} />
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          <Disclosure summary={`${S.packChange} (current: ${view.pack.name})`}>
            <PackChooser storeId={store.id} packs={cards} suggestedId={view.suggestedPackId} replacing />
          </Disclosure>
          <DesignEditor
            key={view.pack.id}
            storeId={store.id}
            pack={view.pack}
            initial={view.draft}
            products={view.products}
            categories={view.categories}
            pages={view.pages}
            states={view.states.map((s) => ({ key: s.key, show: s.visibility.show, reason: s.visibility.reason ?? null }))}
            liveVersion={view.published?.version ?? null}
            unpublishedChanges={view.unpublishedChanges}
            versions={view.versions.map((v) => ({ version: v.version, action: v.action, restoredFrom: v.restoredFrom, createdAt: v.createdAt.toISOString(), isLive: v.isLive }))}
            canPublish={view.canPublish}
            storeIsLive={store.status === "active"}
          />
        </div>
      )}
    </>
  );
}
