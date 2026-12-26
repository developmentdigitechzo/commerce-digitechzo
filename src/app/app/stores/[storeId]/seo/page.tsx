import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { canonicalOriginForStore } from "@/server/modules/domains";
import { getSeoEntityContext, getSeoMeta, listRedirects, listSeoStatus, type SeoEntityStatus } from "@/server/modules/seo";
import { SEO_ENTITY_TYPES, type SeoEntityType } from "@/server/db/schema-seo";
import { isDomainError } from "@/server/modules/errors";
import { Alert, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { Panel } from "@/components/studio/panel";
import { MAX_REDIRECTS_PER_STORE } from "@/lib/redirect-rules";
import { DeleteRedirectForm, RedirectForm, SeoEditor } from "./seo-forms";

export const metadata = { title: "Search settings" };

const TYPE_LABEL: Record<SeoEntityType, string> = { home: "Home", product: "Product", category: "Category", page: "Page", blog_post: "Blog post" };

function parseEntity(raw: string | undefined): { type: SeoEntityType; id: string | null } | null {
  if (!raw) return null;
  const [type, id] = raw.split(":");
  if (!(SEO_ENTITY_TYPES as readonly string[]).includes(type ?? "")) return null;
  return { type: type as SeoEntityType, id: id || null };
}

const key = (e: Pick<SeoEntityStatus, "entityType" | "entityId">) => `${e.entityType}:${e.entityId ?? ""}`;

export default async function SeoPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ entity?: string }> }) {
  const { storeId } = await params;
  const { entity } = await searchParams;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Search settings" }];
  const back = <ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>;
  if (store.mode !== "native") {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Search settings" />
        <EmptyState title="Connected stores keep their own website" body="Search settings for your website stay with you. DigiTechzo does not host or change it." action={back} />
      </>
    );
  }
  if (!can(ctx.role, "seo.manage")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Search settings" />
        <EmptyState title="You do not have access to search settings" body="Ask your workspace owner or an admin to change your role." action={back} />
      </>
    );
  }

  const [status, redirects, origin] = await Promise.all([listSeoStatus(db, ctx, store.id), listRedirects(db, ctx, store.id), canonicalOriginForStore(db, store)]);
  const selected = parseEntity(entity);
  const selectedRow = selected ? status.entities.find((e) => key({ entityType: selected.type, entityId: selected.id }) === key(e)) : undefined;
  let editor: React.ReactNode = null;
  if (selected && selectedRow) {
    const [meta, ectx] = await Promise.all([getSeoMeta(db, ctx, store.id, selected.type, selected.id), getSeoEntityContext(db, ctx, store.id, selected.type, selected.id)]);
    editor = (
      <Panel hue="violet" scene="writing" title={ectx.name} note={`${TYPE_LABEL[selected.type]}: how it introduces itself in search results.`}>
        <div>
          <SeoEditor
            key={key(selectedRow)}
            storeId={store.id}
            entityType={selected.type}
            entityId={selected.id}
            previewUrl={`${origin ?? ""}${ectx.path}`}
            fallbackTitle={ectx.fallbackTitle}
            fallbackDescription={ectx.fallbackDescription}
            initial={{
              metaTitle: meta?.metaTitle ?? "",
              metaDescription: meta?.metaDescription ?? "",
              robots: meta?.robots ?? "index",
              canonicalUrl: meta?.canonicalUrl ?? "",
              ogTitle: meta?.ogTitle ?? "",
              ogDescription: meta?.ogDescription ?? "",
              ogImageUrl: meta?.ogImageUrl ?? "",
            }}
          />
        </div>
      </Panel>
    );
  }

  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Search settings"
        description="Titles, descriptions and redirects that decide how your pages appear in search results and when shared. No ranking or traffic numbers are shown because none are measured."
      />
      <div className="flex flex-col gap-6">
        <Panel hue="sky" scene="globe" title="Pages" note="Two dots per page: title and description. Fill both.">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-graphite-700" data-testid="seo-summary">
              {status.missingTitles} of {status.entities.length} pages have no page title and {status.missingDescriptions} have no description. Pages without one use an automatic title and description.
            </p>
            {status.truncated && <Alert tone="info">Only the most recently changed products are listed.</Alert>}
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="seo-list">
              {status.entities.map((e) => (
                <li key={key(e)}>
                  <Link
                    href={`/app/stores/${store.id}/seo?entity=${e.entityType}${e.entityId ? `:${e.entityId}` : ""}#editor`}
                    className="flex h-full min-h-28 flex-col justify-between gap-3 rounded-[var(--radius-card)] bg-graphite-50 p-4 ring-1 ring-inset ring-graphite-200 transition-[transform,background-color] duration-200 ease-spring hover:-translate-y-1 hover:bg-hue-soft active:scale-[0.98] aria-[current=true]:bg-hue-soft aria-[current=true]:ring-[3px] aria-[current=true]:ring-hue-ink"
                    data-testid="seo-entity"
                    aria-current={selectedRow && key(selectedRow) === key(e) ? "true" : undefined}
                  >
                    <span className="min-w-0">
                      <span className="block break-words text-base font-bold leading-5 tracking-[-0.015em] text-navy-900">{e.name}</span>
                      <span className="mt-1 block text-xs text-graphite-600">{TYPE_LABEL[e.entityType]}{!e.public ? " · not visible to shoppers yet" : ""}{e.robots === "noindex" ? " · hidden from search" : ""}</span>
                    </span>
                    <span className="flex items-center gap-2 text-xs font-semibold text-graphite-700">
                      <span aria-hidden="true" className="flex shrink-0 gap-1">
                        {[e.hasTitle, e.hasDescription].map((on, i) => (
                          <span key={i} className={`h-3.5 w-3.5 rounded-full ${on ? "bg-success-700" : "border-2 border-dashed border-graphite-400"}`} />
                        ))}
                      </span>
                      {e.hasTitle && e.hasDescription ? "Title and description set" : !e.hasTitle && !e.hasDescription ? "Missing title and description" : !e.hasTitle ? "Missing title" : "Missing description"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </Panel>

        <div id="editor" className="scroll-mt-4">
          {editor ?? <Alert tone="info">Choose a page above to edit how it appears in search results.</Alert>}
        </div>

        <Panel hue="marigold" scene="delivery" title="Redirects" note="Send visitors from an old address to a new one on your own store.">
          <div className="flex flex-col gap-5">
            <p className="text-sm text-graphite-700">Redirects only apply to addresses that do not already show a page. Up to {MAX_REDIRECTS_PER_STORE} per store; loops and long chains are refused.</p>
            {redirects.length === 0 ? (
              <EmptyState title="No redirects yet" body="Add one if you moved or renamed a page." />
            ) : (
              <ul className="grid gap-3" data-testid="redirect-list">
                {redirects.map((r) => (
                  <li key={r.id} className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-hue-soft p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="redirect-row">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2 font-mono text-[0.8125rem] font-semibold text-navy-900">
                      <span className="break-all rounded-full bg-white px-3 py-1.5 text-graphite-700 line-through decoration-graphite-400">{r.fromPath}</span>
                      <span aria-hidden="true" className="animate-slide text-hue-ink">→</span>
                      <span className="sr-only">to</span>
                      <span className="break-all rounded-full bg-navy-900 px-3 py-1.5 text-white">{r.toPath}</span>
                      <span className="font-sans text-xs font-medium text-graphite-700">{r.status === 301 ? "permanent" : "temporary"}</span>
                    </span>
                    <DeleteRedirectForm storeId={store.id} redirectId={r.id} label={r.fromPath} />
                  </li>
                ))}
              </ul>
            )}
            <RedirectForm storeId={store.id} />
          </div>
        </Panel>
      </div>
    </>
  );
}
