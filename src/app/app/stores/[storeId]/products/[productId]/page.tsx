import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getProduct, listCategories, listStockMovements } from "@/server/modules/catalogue";
import { isDomainError } from "@/server/modules/errors";
import { Alert, Card, PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { productStatusMeta, stockLevel, stockLevelMeta } from "@/lib/catalogue-status";
import { formatDateTime } from "@/lib/format";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { ProductForm } from "../product-form";
import { saveVariantWeightAction } from "@/server/actions/catalogue";
import { AField, ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { ProductPhotos, SizeGuideForm } from "../product-photos";
import { MAX_PRODUCT_IMAGES, listProductImages } from "@/server/modules/media";
import { getProductExtras } from "@/server/modules/product-studio";
import { storeLineage } from "@/server/modules/studio";
import { resolveIndustryAi } from "@/server/modules/industry-ai";
import { AddVariantForm, AdjustStockForm, ArchiveProductForm, ArchiveVariantForm } from "../variant-forms";

export const metadata = { title: "Product" };

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string; productId: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { storeId, productId } = await params;
  const sp = await searchParams;
  const { ctx } = await requireContext();
  const db = await getDb();
  const notFoundOn = (e: unknown) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  };
  const store = await getStore(db, ctx, storeId).catch(notFoundOn);
  if (store.mode !== "native") redirect(`/app/stores/${store.id}/products`);
  const detail = await getProduct(db, ctx, store.id, productId).catch(notFoundOn);
  const { product, variants } = detail;
  const canWrite = can(ctx.role, "catalogue.write");
  const currency = product.currency;
  const archived = product.status === "archived";
  const [categories, histories, images, extras, studio] = await Promise.all([
    listCategories(db, ctx, store.id),
    Promise.all(variants.map((v) => listStockMovements(db, ctx, store.id, v.id, 8))),
    listProductImages(db, ctx, store.id, product.id),
    getProductExtras(db, ctx, store.id, product.id),
    storeLineage(db, ctx.tenantId, store.id).then(resolveIndustryAi),
  ]);
  const canMedia = can(ctx.role, "media.manage") && !archived;

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-graphite-500">
        <Link href="/app/stores" className="hover:underline">Stores</Link> /{" "}
        <Link href={`/app/stores/${store.id}`} className="hover:underline">{store.name}</Link> /{" "}
        <Link href={`/app/stores/${store.id}/products`} className="hover:underline">Products</Link> /{" "}
        <span className="text-graphite-700">{product.name}</span>
      </nav>
      <PageHeader
        eyebrow="Product"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {product.name}
            <span data-testid="product-status"><StatusBadge meta={productStatusMeta[product.status]} /></span>
          </span>
        }
        description={`${formatMinor(product.basePriceMinor, currency)} · /${product.slug}`}
      />
      <div className="flex flex-col gap-6">
        {sp.created && (
          <Alert tone="success">
            {variants.length > 0 && product.status === "active"
              ? "Product created and active."
              : "Product created. Add at least one variant to track stock, and set the status to Active to complete the catalogue step."}
          </Alert>
        )}
        {!canWrite && <Alert tone="info">Your role can view the catalogue but not change it.</Alert>}

        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <Card className="p-5">
            <h2 className="mb-4 text-sm font-semibold text-navy-900">Details</h2>
            <ProductForm
              storeId={store.id}
              currency={currency}
              categories={categories.map((c) => ({ id: c.id, name: c.name }))}
              readOnly={!canWrite}
              defaults={{
                productId: product.id,
                name: product.name,
                slug: product.slug,
                description: product.description,
                status: product.status,
                price: minorToMajorString(product.basePriceMinor, currency),
                categoryId: product.categoryId ?? "",
                hsnCode: product.hsnCode ?? "",
                taxPercent: product.taxRateBp === null ? "" : String(product.taxRateBp / 100),
              }}
            />
          </Card>
          {canWrite && (
            <Card className="h-fit p-5">
              <h2 className="text-sm font-semibold text-navy-900">{archived ? "Archived product" : "Archive"}</h2>
              <p className="mb-3 mt-1 text-sm text-graphite-700">
                {archived
                  ? "Archived products are hidden from the default list. Restoring returns it as a draft."
                  : "Hide this product from the default list. Stock history and audit records are kept."}
              </p>
              <ArchiveProductForm storeId={store.id} productId={product.id} archived={archived} />
            </Card>
          )}
        </div>

        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-navy-900">Photos</h2>
            <span className="text-xs text-graphite-500">{images.length} of {MAX_PRODUCT_IMAGES}</span>
          </div>
          <ProductPhotos
            storeId={store.id}
            productId={product.id}
            images={images}
            variants={variants.map((v) => ({ id: v.id, title: v.title }))}
            canEdit={canMedia}
            maxImages={MAX_PRODUCT_IMAGES}
          />
        </Card>

        {extras && (Object.keys(extras.attributes ?? {}).length > 0 || (extras.features ?? []).length > 0) && (
          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold text-navy-900">Details you confirmed</h2>
            <dl className="grid gap-2 sm:grid-cols-2">
              {Object.entries(extras.attributes ?? {}).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs font-medium text-graphite-500">{studio.copyAttributes.find((a) => a.key === k)?.label ?? k}</dt>
                  <dd className="break-words text-sm text-graphite-900">{v}</dd>
                </div>
              ))}
            </dl>
            {(extras.features ?? []).length > 0 && (
              <ul className="mt-3 list-disc pl-5 text-sm text-graphite-900">
                {(extras.features ?? []).map((f) => <li key={f}>{f}</li>)}
              </ul>
            )}
          </Card>
        )}

        {studio.addOns.some((a) => a.key === "apparel_size_guide") && (
          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold text-navy-900">Size guide</h2>
            <SizeGuideForm storeId={store.id} productId={product.id} canEdit={canWrite && !archived} guide={extras?.sizeGuide ?? null} />
          </Card>
        )}

        <Card>
          <div className="flex items-center justify-between border-b border-graphite-200 px-5 py-3">
            <h2 className="text-sm font-semibold text-navy-900">Variants and stock</h2>
            <span className="text-xs text-graphite-500">{variants.length} active variant{variants.length === 1 ? "" : "s"}</span>
          </div>
          {variants.length === 0 ? (
            <p className="px-5 py-6 text-sm text-graphite-700" data-testid="no-variants">
              No variants yet. A variant carries the SKU, optional price override and the stock count.
            </p>
          ) : (
            <ul className="divide-y divide-graphite-200" data-testid="variant-list">
              {variants.map((v, i) => {
                const level = stockLevel(v.trackStock ? v.onHand : null);
                const history = histories[i] ?? [];
                return (
                  <li key={v.id} className="px-5 py-4" data-testid="variant-row">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-graphite-900">{v.title}</span>
                          <code className="rounded bg-graphite-100 px-1.5 py-0.5 font-mono text-xs">{v.sku}</code>
                        </div>
                        <div className="mt-1 text-sm text-graphite-700">
                          {Object.entries(v.optionValues).map(([k, val]) => `${k}: ${val}`).join(" · ") || "No options"}
                          {" · "}
                          {v.priceOverrideMinor === null ? "Base price" : formatMinor(v.priceOverrideMinor, currency)}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm tabular-nums" data-testid="variant-on-hand">
                          {v.trackStock ? <><strong>{v.onHand}</strong> on hand</> : "Not tracked"}
                        </span>
                        <StatusBadge meta={stockLevelMeta[level]} />
                      </div>
                    </div>
                    {canWrite && v.trackStock && (
                      <details className="mt-3 rounded-lg border border-graphite-200 bg-graphite-50 p-3">
                        <summary className="cursor-pointer text-sm font-medium text-accent-700">Adjust stock</summary>
                        <div className="mt-3">
                          <AdjustStockForm storeId={store.id} variantId={v.id} sku={v.sku} />
                        </div>
                      </details>
                    )}
                    {v.trackStock && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-sm text-graphite-700">Stock history ({history.length})</summary>
                        {history.length === 0 ? (
                          <p className="mt-2 text-sm text-graphite-500">No stock movements yet.</p>
                        ) : (
                          <div className="mt-2 overflow-x-auto">
                            <table className="w-full min-w-[28rem] text-left text-sm">
                              <thead className="text-xs uppercase tracking-wide text-graphite-500">
                                <tr>
                                  <th scope="col" className="py-1 pr-3 font-medium">When</th>
                                  <th scope="col" className="py-1 pr-3 text-right font-medium">Change</th>
                                  <th scope="col" className="py-1 pr-3 text-right font-medium">On hand after</th>
                                  <th scope="col" className="py-1 font-medium">Reason</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-graphite-200">
                                {history.map((m) => (
                                  <tr key={m.id}>
                                    <td className="py-1 pr-3 text-graphite-700">{formatDateTime(m.createdAt, store.timezone)}</td>
                                    <td className="py-1 pr-3 text-right tabular-nums">{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                                    <td className="py-1 pr-3 text-right tabular-nums">{m.onHandAfter}</td>
                                    <td className="py-1 text-graphite-700">{m.reason}{m.note ? ` — ${m.note}` : ""}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </details>
                    )}
                    {canWrite && !v.archivedAt && (
                      <ActionForm action={saveVariantWeightAction} className="mt-2 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="storeId" value={store.id} />
                        <input type="hidden" name="variantId" value={v.id} />
                        <div className="w-40">
                          <AField label="Weight (grams)" name="weightGrams" defaultValue={v.weightGrams === null ? "" : String(v.weightGrams)} inputMode="numeric" />
                        </div>
                        <SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">Save weight</SubmitButton>
                      </ActionForm>
                    )}
                    {canWrite && (
                      <div className="mt-2 flex justify-end">
                        <ArchiveVariantForm storeId={store.id} variantId={v.id} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {canWrite && !archived && (
          <Card className="p-5">
            <h2 className="mb-4 text-sm font-semibold text-navy-900">Add a variant</h2>
            <AddVariantForm storeId={store.id} productId={product.id} currency={currency} />
          </Card>
        )}
      </div>
    </>
  );
}
