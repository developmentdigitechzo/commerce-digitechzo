import { isUuid } from "@/lib/ids";
import { DiscardDraft } from "./discard-draft";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { countProductsByStatus, listCategories, listProducts } from "@/server/modules/catalogue";
import { isDomainError } from "@/server/modules/errors";
import { Alert, ButtonLink, EmptyState, PageHeader, Select, buttonClass, cx } from "@/components/ui";
import { Icon } from "@/components/icons";
import { hueFor } from "@/components/commerce/look";
import { Fold, Pager, Panel, ProductPicture, SearchField, ViewSwitch } from "@/components/commerce/pieces";
import { publicImagesByProduct } from "@/server/modules/media";
import { StatusBadge } from "@/components/status-badge";
import { productStatusMeta, stockLevel, stockLevelMeta } from "@/lib/catalogue-status";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { MAX_OPEN_DRAFTS, listOpenStudioDrafts } from "@/server/modules/product-studio";
import { CategoryEditor, CategoryForm } from "./category-form";

export const metadata = { title: "Products" };
const PAGE_SIZE = 24;
const SELECT = "min-h-12 w-full min-w-0 rounded-full border border-graphite-400 bg-white px-4 text-base font-medium text-graphite-900 shadow-e1 focus:border-accent-600 focus:outline-none focus:ring-4 focus:ring-accent-600/20 md:text-sm lg:w-44";
const STOCK_PILL = {
  ok: "bg-success-50 text-success-700",
  low: "bg-warning-50 text-warning-700",
  out: "bg-danger-50 text-danger-700",
  untracked: "bg-white text-graphite-700",
} as const;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ProductsPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<SP>;
}) {
  const { storeId } = await params;
  const sp = await searchParams;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });

  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Products" }];

  if (store.mode !== "native") {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Products" />
        <EmptyState
          title="Catalogue is managed on your connected platform"
          body="This store is connected from an external website. Its products and stock are managed there; DigiTechzo does not edit them."
          action={<ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>}
        />
      </>
    );
  }

  const q = one(sp.q).trim();
  const statusParam = one(sp.status);
  const status = (["all", "draft", "active", "archived"] as const).find((s) => s === statusParam) ?? "visible";
  const categoryId = isUuid(one(sp.category)) ? one(sp.category) : "";
  const page = Math.min(100_000, Math.max(1, Number.parseInt(one(sp.page), 10) || 1));

  const canWrite = can(ctx.role, "catalogue.write");
  const [{ rows, total }, categories, counts] = await Promise.all([
    listProducts(db, ctx, store.id, {
      q,
      status: status === "visible" ? undefined : status,
      categoryId: categoryId || undefined,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
    listCategories(db, ctx, store.id),
    countProductsByStatus(db, ctx, store.id),
  ]);
  const canStudio = canWrite && can(ctx.role, "media.manage");
  const drafts = canStudio ? await listOpenStudioDrafts(db, ctx, store.id) : [];
  const filtered = Boolean(q || categoryId || status !== "visible" || page > 1);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const table = one(sp.view) === "table";
  const pictures = await publicImagesByProduct(db, { id: store.id, tenantId: ctx.tenantId }, rows.map((r) => r.id), { primaryOnly: true });
  const base = `/app/stores/${store.id}/products`;
  const qs = (p: number, over: { category?: string; view?: "table" | "" } = {}) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (statusParam) u.set("status", statusParam);
    const c = over.category ?? categoryId;
    if (c) u.set("category", c);
    if ((over.view ?? (table ? "table" : "")) === "table") u.set("view", "table");
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return `${base}${s ? `?${s}` : ""}`;
  };

  const shelf = (id: string, label: string, active: boolean) => (
    <li key={id || "all"} className="shrink-0">
      <Link href={qs(1, { category: id })} aria-current={active ? "true" : undefined} className="group/shelf flex w-20 flex-col items-center gap-1.5 text-center transition-transform duration-200 ease-spring active:scale-95">
        <span className={cx("flex h-16 w-16 items-center justify-center overflow-hidden rounded-[1.25rem] transition-transform duration-300 ease-spring group-hover/shelf:-translate-y-1 group-hover/shelf:-rotate-3", active && "ring-2 ring-navy-900 ring-offset-2")}>
          {id ? <ProductPicture name={label} className="h-full w-full" /> : <span className="flex h-full w-full items-center justify-center bg-navy-900 text-white"><Icon name="overview" size="lg" /></span>}
        </span>
        <span className={cx("line-clamp-2 w-full break-words text-xs leading-4", active ? "font-bold text-navy-900" : "font-medium text-graphite-700")}>{label}</span>
      </Link>
    </li>
  );

  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Products"
        description={`${counts.active} active · ${counts.draft} draft · ${counts.archived} archived. Prices in ${store.currency}.`}
        actions={
          <>
            {canStudio && (
              <ButtonLink href={`${base}/studio`} data-testid="open-studio">
                <Icon name="ai" size="sm" /> Add with photo
              </ButtonLink>
            )}
            {canWrite && <ButtonLink href={`${base}/new`} variant="secondary">New product</ButtonLink>}
            <ButtonLink href={`/app/stores/${store.id}/ai-features`} variant="secondary">AI features</ButtonLink>
          </>
        }
      />
      <div className="hue-marigold">
        {one(sp.drafts) === "full" && drafts.length >= MAX_OPEN_DRAFTS && (
          <div className="mb-4"><Alert tone="warning" title="Too many unfinished products">Finish or discard one below, then add a new product with a photo.</Alert></div>
        )}
        {drafts.length > 0 && (
          <ul className="stagger -mx-4 mb-5 flex gap-3 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:px-0" data-testid="studio-drafts">
            {drafts.map((d) => {
              const title = d.data.title || d.data.name || "Untitled";
              return (
                <li key={d.id} className="hue-teal flex w-72 shrink-0 items-center gap-3 rounded-[var(--radius-card)] bg-hue-soft p-3 text-sm">
                  <ProductPicture name={title} className="h-16 w-16 shrink-0 rounded-2xl" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-medium text-hue-ink">Unfinished product</span>
                    <strong className="block truncate text-navy-900">{title}</strong>
                    <span className="block truncate text-xs text-graphite-700">saved {formatDateTime(d.updatedAt, store.timezone)}</span>
                    <Link href={`${base}/studio?draft=${d.id}`} className="-ml-1 inline-flex min-h-11 items-center gap-1 px-1 font-semibold text-hue-ink md:min-h-8">
                      Continue draft <Icon name="next" size="sm" />
                    </Link>{" "}
                    {canWrite && <DiscardDraft storeId={store.id} draftId={d.id} title={title} />}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {categories.length > 0 && (
          <nav aria-label="Categories" className="-mx-4 mb-5 overflow-x-auto px-4 py-1.5 scrollbar-none sm:mx-0 sm:px-1">
            <ul className="stagger flex gap-3" data-testid="category-list">
              {shelf("", "All", !categoryId)}
              {categories.map((c) => shelf(c.id, c.name, c.id === categoryId))}
            </ul>
          </nav>
        )}

        <form method="get" role="search" className="mb-5 flex flex-wrap items-center gap-2.5" data-testid="product-filters">
          {table && <input type="hidden" name="view" value="table" />}
          <SearchField id="product-q" label="Search products" defaultValue={q} placeholder="Search name, handle or SKU" />
          <div className="order-last grid w-full grid-cols-2 gap-2 lg:order-none lg:flex lg:w-auto">
            <Select name="status" defaultValue={statusParam || ""} aria-label="Status filter" className={SELECT}>
              <option value="">Active and draft</option>
              <option value="active">Active</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
              <option value="all">All, incl. archived</option>
            </Select>
            <Select name="category" defaultValue={categoryId} aria-label="Category filter" className={SELECT}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </div>
            <button type="submit" className={buttonClass("primary", "min-h-12 rounded-full px-6")}>Apply</button>
            {filtered && <Link href={base} className={buttonClass("ghost", "rounded-full")}>Clear</Link>}
            {rows.length > 0 && <span className="ml-auto"><ViewSwitch table={table} cardsHref={qs(page, { view: "" })} tableHref={qs(page, { view: "table" })} /></span>}
        </form>

        {rows.length === 0 ? (
          filtered ? (
            <EmptyState
              title="No products match these filters"
              body="Try a different search term, or clear the filters to see everything in this store."
              action={<ButtonLink href={base} variant="secondary">Clear filters</ButtonLink>}
            />
          ) : (
            <EmptyState
              title="No products yet"
              body={
                canWrite
                  ? "Add your first product with a price. Activate it to complete the catalogue step of your setup checklist."
                  : "No products have been added to this store yet. Your role can view the catalogue but not edit it."
              }
              action={canWrite ? <ButtonLink href={`${base}/new`}>Add first product</ButtonLink> : undefined}
            />
          )
        ) : (
          <>
            {table && (
              <div className="hidden overflow-x-auto rounded-[var(--radius-card)] border border-graphite-200 bg-white shadow-e1 md:block">
                <table className="w-full text-left text-sm" data-testid="products-table">
                  <thead className="bg-hue-soft text-xs text-hue-ink">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-semibold">Product</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Price</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Category</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Variants</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Stock</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-graphite-200">
                    {rows.map((p) => (
                      <tr key={p.id} className="transition-colors duration-150 hover:bg-hue-soft/40" data-testid="product-row">
                        <td className="px-4 py-2.5">
                          <span className="flex items-center gap-3">
                            <ProductPicture name={p.name} src={pictures.get(p.id)?.[0]?.src} className="h-11 w-11 shrink-0 rounded-xl" />
                            <span className="min-w-0">
                              <Link href={`${base}/${p.id}`} className="font-semibold text-navy-900 hover:underline">{p.name}</Link>
                              <span className="block font-mono text-xs text-graphite-500">{p.slug}</span>
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5"><StatusBadge meta={productStatusMeta[p.status]} /></td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular">{formatMinor(p.basePriceMinor, p.currency)}</td>
                        <td className="px-4 py-2.5 text-graphite-700">{p.categoryName ?? "—"}</td>
                        <td className="px-4 py-2.5 text-right tabular">{p.variantCount}</td>
                        <td className="px-4 py-2.5">
                          {p.variantCount === 0 ? (
                            <span className="text-graphite-500">No variants</span>
                          ) : (
                            <span className="inline-flex items-center gap-2">
                              <span className="tabular">{p.stockOnHand ?? "—"}</span>
                              {p.stockOnHand !== null && <StatusBadge meta={stockLevelMeta[stockLevel(p.stockOnHand)]} />}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-graphite-700">{formatDateTime(p.updatedAt, store.timezone)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <ul className={cx("stagger grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4", table && "md:hidden")} data-testid="products-cards">
              {rows.map((p) => {
                const level = p.variantCount === 0 ? null : stockLevel(p.stockOnHand);
                return (
                  <li
                    key={p.id}
                    className={cx(
                      hueFor(p.name),
                      "group/card relative flex flex-col overflow-hidden rounded-[var(--radius-card)] bg-white shadow-e1 transition-[transform,box-shadow] duration-300 ease-spring hover:-translate-y-1.5 hover:shadow-e3 active:scale-[0.97]",
                    )}
                  >
                    <div className={cx("relative overflow-hidden", p.status !== "active" && "opacity-60 grayscale-[0.6]")}>
                      <ProductPicture name={p.name} src={pictures.get(p.id)?.[0]?.src} className="aspect-square w-full transition-transform duration-500 ease-spring group-hover/card:scale-[1.06]" />
                    </div>
                    {p.status !== "active" && <span className="absolute left-2 top-2"><StatusBadge meta={productStatusMeta[p.status]} /></span>}
                    <div className="relative flex flex-1 flex-col gap-1 p-3 pt-5">
                      <span className={cx("absolute -top-3.5 left-3 inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-bold shadow-e1", level ? STOCK_PILL[level] : "bg-white text-graphite-700")}>
                        {level === null ? "No variants" : level === "untracked" ? "Not tracked" : level === "out" ? "Out of stock" : level === "low" ? `Only ${p.stockOnHand} left` : `${p.stockOnHand} in stock`}
                      </span>
                      <span className="text-lg font-extrabold leading-6 tracking-[-0.02em] text-navy-900 tabular">{formatMinor(p.basePriceMinor, p.currency)}</span>
                      <Link href={`${base}/${p.id}`} className="line-clamp-2 break-words text-sm font-medium leading-5 text-graphite-900 after:absolute after:inset-0 after:-top-[100vw]">
                        {p.name}
                      </Link>
                      <span className="mt-auto truncate pt-1 text-xs text-graphite-600">
                        {[p.categoryName, p.variantCount > 0 ? `${p.variantCount} variant${p.variantCount === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ") || "No category"}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>

            <Pager prev={page > 1 ? qs(page - 1) : null} next={page < pages ? qs(page + 1) : null}>
              Showing {(page - 1) * PAGE_SIZE + 1}–{(page - 1) * PAGE_SIZE + rows.length} of {total}
            </Pager>
          </>
        )}

        {(canWrite || categories.length === 0) && (
          <Panel title="Categories" icon="categories" className="reveal mt-8" aside={categories.length > 0 ? `${categories.length} so far` : undefined}>
            <p className="text-sm text-graphite-700">
              {categories.length === 0 ? "No categories yet. Categories are optional." : "Each category is a shelf at the top of this page and a section in your shop."}
            </p>
            {canWrite && categories.length > 0 && (
              <ul className="mt-4 flex flex-col gap-2" data-testid="category-editors">
                {categories.map((c) => (
                  <li key={c.id}>
                    <Fold summary={c.name} icon="settings">
                      <CategoryEditor storeId={store.id} category={{ id: c.id, name: c.name, hsnCode: c.hsnCode ?? "", taxPercent: c.taxRateBp === null ? "" : String(c.taxRateBp / 100) }} />
                    </Fold>
                  </li>
                ))}
              </ul>
            )}
            {canWrite && <CategoryForm storeId={store.id} />}
          </Panel>
        )}
      </div>
    </>
  );
}
