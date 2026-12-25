import { isUuid } from "@/lib/ids";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { countProductsByStatus, listCategories, listProducts } from "@/server/modules/catalogue";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, Card, EmptyState, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { productStatusMeta, stockLevel, stockLevelMeta } from "@/lib/catalogue-status";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { listOpenStudioDrafts } from "@/server/modules/product-studio";
import { CategoryForm } from "./category-form";

export const metadata = { title: "Products" };
const PAGE_SIZE = 25;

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

  const header = (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-graphite-500">
        <Link href="/app/stores" className="hover:underline">Stores</Link> /{" "}
        <Link href={`/app/stores/${store.id}`} className="hover:underline">{store.name}</Link> /{" "}
        <span className="text-graphite-700">Products</span>
      </nav>
    </>
  );

  if (store.mode !== "native") {
    return (
      <>
        {header}
        <PageHeader title="Products" />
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
  const qs = (p: number) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (statusParam) u.set("status", statusParam);
    if (categoryId) u.set("category", categoryId);
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return `/app/stores/${store.id}/products${s ? `?${s}` : ""}`;
  };

  return (
    <>
      {header}
      <PageHeader
        title="Products"
        description={`${counts.active} active · ${counts.draft} draft · ${counts.archived} archived. Prices in ${store.currency}.`}
        actions={
          <span className="flex flex-wrap gap-2">
            <ButtonLink href={`/app/stores/${store.id}/ai-features`} variant="secondary">AI features</ButtonLink>
            {canWrite && <ButtonLink href={`/app/stores/${store.id}/products/new`} variant="secondary">New product</ButtonLink>}
            {canStudio && <ButtonLink href={`/app/stores/${store.id}/products/studio`} data-testid="open-studio">Add with photo</ButtonLink>}
          </span>
        }
      />
      {drafts.length > 0 && (
        <ul className="mb-4 flex flex-col gap-2" data-testid="studio-drafts">
          {drafts.slice(0, 5).map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-graphite-200 bg-white px-4 py-3 text-sm">
              <span className="text-graphite-700">
                Unfinished product: <strong className="text-graphite-900">{d.data.title || d.data.name || "Untitled"}</strong> · saved {formatDateTime(d.updatedAt, store.timezone)}
              </span>
              <Link href={`/app/stores/${store.id}/products/studio?draft=${d.id}`} className={buttonClass("secondary")}>Continue draft</Link>
            </li>
          ))}
        </ul>
      )}

      <form method="get" role="search" className="mb-4 grid gap-3 sm:grid-cols-[1fr_11rem_11rem_auto]" data-testid="product-filters">
        <Input name="q" type="search" defaultValue={q} placeholder="Search name, handle or SKU" aria-label="Search products" maxLength={100} />
        <Select name="status" defaultValue={statusParam || ""} aria-label="Status filter">
          <option value="">Active and draft</option>
          <option value="active">Active</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
          <option value="all">All, incl. archived</option>
        </Select>
        <Select name="category" defaultValue={categoryId} aria-label="Category filter">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
        <div className="flex gap-2">
          <button type="submit" className={buttonClass("secondary")}>Apply</button>
          {filtered && (
            <Link href={`/app/stores/${store.id}/products`} className={buttonClass("ghost")}>Clear</Link>
          )}
        </div>
      </form>

      {rows.length === 0 ? (
        filtered ? (
          <EmptyState
            title="No products match these filters"
            body="Try a different search term, or clear the filters to see everything in this store."
            action={<ButtonLink href={`/app/stores/${store.id}/products`} variant="secondary">Clear filters</ButtonLink>}
          />
        ) : (
          <EmptyState
            title="No products yet"
            body={
              canWrite
                ? "Add your first product with a price. Activate it to complete the catalogue step of your setup checklist."
                : "No products have been added to this store yet. Your role can view the catalogue but not edit it."
            }
            action={canWrite ? <ButtonLink href={`/app/stores/${store.id}/products/new`}>Add first product</ButtonLink> : undefined}
          />
        )
      ) : (
        <>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm" data-testid="products-table">
              <thead className="border-b border-graphite-200 text-xs uppercase tracking-wide text-graphite-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Product</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Price</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Category</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Variants</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Stock</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-graphite-200">
                {rows.map((p) => (
                  <tr key={p.id} className="hover:bg-graphite-50" data-testid="product-row">
                    <td className="px-4 py-2.5">
                      <Link href={`/app/stores/${store.id}/products/${p.id}`} className="font-medium text-navy-900 hover:underline">{p.name}</Link>
                      <div className="font-mono text-xs text-graphite-500">{p.slug}</div>
                    </td>
                    <td className="px-4 py-2.5"><StatusBadge meta={productStatusMeta[p.status]} /></td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatMinor(p.basePriceMinor, p.currency)}</td>
                    <td className="px-4 py-2.5 text-graphite-700">{p.categoryName ?? "—"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{p.variantCount}</td>
                    <td className="px-4 py-2.5">
                      {p.variantCount === 0 ? (
                        <span className="text-graphite-500">No variants</span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <span className="tabular-nums">{p.stockOnHand ?? "—"}</span>
                          {p.stockOnHand !== null && <StatusBadge meta={stockLevelMeta[stockLevel(p.stockOnHand)]} />}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-graphite-700">{formatDateTime(p.updatedAt, store.timezone)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <ul className="flex flex-col gap-2 md:hidden" data-testid="products-cards">
            {rows.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/app/stores/${store.id}/products/${p.id}`}
                  className="block rounded-[var(--radius-card)] border border-graphite-200 bg-white p-3 hover:bg-graphite-50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words font-medium text-navy-900">{p.name}</span>
                    <StatusBadge meta={productStatusMeta[p.status]} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-graphite-700">
                    <span className="tabular-nums">{formatMinor(p.basePriceMinor, p.currency)}</span>
                    <span>
                      {p.variantCount === 0
                        ? "No variants"
                        : `${p.variantCount} variant${p.variantCount === 1 ? "" : "s"} · ${p.stockOnHand ?? "untracked"}${p.stockOnHand !== null ? " in stock" : ""}`}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex items-center justify-between text-sm text-graphite-700">
            <span>
              Showing {(page - 1) * PAGE_SIZE + 1}–{(page - 1) * PAGE_SIZE + rows.length} of {total}
            </span>
            <span className="flex gap-2">
              {page > 1 && <Link className={buttonClass("secondary")} href={qs(page - 1)}>Previous</Link>}
              {page < pages && <Link className={buttonClass("secondary")} href={qs(page + 1)}>Next</Link>}
            </span>
          </div>
        </>
      )}

      <Card className="mt-8 p-5">
        <h2 className="text-sm font-semibold text-navy-900">Categories</h2>
        {categories.length === 0 ? (
          <p className="mt-2 text-sm text-graphite-700">No categories yet. Categories are optional.</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2" data-testid="category-list">
            {categories.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/app/stores/${store.id}/products?category=${c.id}`}
                  className="inline-flex rounded-full border border-graphite-200 bg-graphite-50 px-3 py-1 text-sm text-graphite-700 hover:bg-graphite-100"
                >
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {canWrite && <CategoryForm storeId={store.id} />}
      </Card>
    </>
  );
}
