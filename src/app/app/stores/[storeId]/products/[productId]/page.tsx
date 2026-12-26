import { notFound, redirect } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getProduct, listCategories, listStockMovements } from "@/server/modules/catalogue";
import { isDomainError } from "@/server/modules/errors";
import { Alert, PageHeader, cx } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { productStatusMeta, stockLevel, stockLevelMeta } from "@/lib/catalogue-status";
import { formatDateTime } from "@/lib/format";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { Icon } from "@/components/icons";
import { hueFor } from "@/components/commerce/look";
import { Fold, Panel, ProductPicture, Shelf } from "@/components/commerce/pieces";
import { ProductForm } from "../product-form";
import { ProductPhotos, SizeGuideForm } from "../product-photos";
import { MAX_PRODUCT_IMAGES, listProductImages } from "@/server/modules/media";
import { getProductExtras } from "@/server/modules/product-studio";
import { storeLineage } from "@/server/modules/studio";
import { resolveIndustryAi } from "@/server/modules/industry-ai";
import { AddVariantForm, AdjustStockForm, ArchiveProductForm, ArchiveVariantForm, EditVariantForm, RestoreVariantForm } from "../variant-forms";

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
  const detail = await getProduct(db, ctx, store.id, productId, { includeArchivedVariants: true }).catch(notFoundOn);
  const { product } = detail;
  const variants = detail.variants.filter((v) => !v.archivedAt);
  const archivedVariants = detail.variants.filter((v) => v.archivedAt);
  // Shoppers never see something priced 0, so say it here instead of leaving the merchant to wonder.
  const unpriced = variants.filter((v) => (v.priceOverrideMinor ?? product.basePriceMinor) <= 0);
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

  const main = images.find((i) => i.isPrimary) ?? images[0];
  const tracked = variants.filter((v) => v.trackStock);
  const units = tracked.reduce((n, v) => n + v.onHand, 0);
  const jump = [
    { href: "#stock", label: "Stock", icon: "inventory" as const },
    { href: "#photos", label: "Photos", icon: "preview" as const },
    { href: "#details", label: "Details", icon: "page" as const },
  ];

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Products", href: `/app/stores/${store.id}/products` }, { label: product.name }]}
        eyebrow="Product"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {product.name}
            <span data-testid="product-status"><StatusBadge meta={productStatusMeta[product.status]} /></span>
          </span>
        }
        description={`${formatMinor(product.basePriceMinor, currency)} · /${product.slug}`}
      />
      <div className="hue-marigold grid gap-5 lg:grid-cols-[17rem_1fr] lg:items-start">
        <aside className={cx(hueFor(product.name), "lg:sticky lg:top-24")}>
          <div className="flex overflow-hidden rounded-[var(--radius-card)] bg-white shadow-e2 lg:flex-col">
            <div className={cx("w-32 shrink-0 overflow-hidden sm:w-44 lg:w-full", archived && "opacity-60 grayscale")}>
              <ProductPicture name={product.name} src={main?.media.previewUrl} eager className="aspect-square h-full w-full animate-pop" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 p-4">
              <span className="text-2xl font-extrabold tracking-[-0.03em] text-navy-900 tabular sm:text-[1.75rem]">{formatMinor(product.basePriceMinor, currency)}</span>
              {tracked.length > 0 ? (
                <>
                  <span className="text-sm text-graphite-700"><strong className="text-lg text-navy-900 tabular">{units}</strong> on the shelf{tracked.length > 1 ? `, ${tracked.length} variants` : ""}</span>
                  <Shelf units={units} className="w-fit" />
                </>
              ) : (
                <span className="text-sm text-graphite-700">{variants.length === 0 ? "Nothing to count yet" : "Stock is not tracked"}</span>
              )}
            </div>
          </div>
          <nav aria-label="On this page" className="mt-3 grid grid-cols-3 gap-2">
            {jump.map((j) => (
              <a key={j.href} href={j.href} className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl bg-hue-soft text-xs font-semibold text-hue-ink transition-transform duration-200 ease-spring hover:-translate-y-0.5 active:scale-95">
                <Icon name={j.icon} />
                {j.label}
              </a>
            ))}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-col gap-5">
          {sp.created && (
            <Alert tone="success">
              {variants.length > 0 && product.status === "active"
                ? "Product created and active."
                : variants.length > 0
                  ? "Product created as a draft. Set the status to Active when shoppers should see it."
                  : "Product created. Add at least one variant to track stock, and set the status to Active to complete the catalogue step."}
            </Alert>
          )}
          {product.status === "active" && unpriced.length > 0 && (
            <Alert tone="warning">
              <span data-testid="unpriced-note">{unpriced.length === variants.length ? "Shoppers cannot see this product: its price is 0." : `Shoppers cannot see ${unpriced.map((v) => v.title).join(", ")}: the price is 0.`} Enter a price above 0 to show it.</span>
            </Alert>
          )}
          {!canWrite && <Alert tone="info">Your role can view the catalogue but not change it.</Alert>}

          <Panel id="stock" title="Variants and stock" icon="inventory" aside={`${variants.length} active variant${variants.length === 1 ? "" : "s"}`}>
            {variants.length === 0 ? (
              <p className="rounded-2xl bg-hue-soft p-4 text-sm text-graphite-700" data-testid="no-variants">
                No variants yet. A variant carries the SKU, optional price override and the stock count.
              </p>
            ) : (
              <ul className="stagger flex flex-col gap-3" data-testid="variant-list">
                {variants.map((v, i) => {
                  const level = stockLevel(v.trackStock ? v.onHand : null);
                  const history = histories[i] ?? [];
                  return (
                    <li key={v.id} className={cx(hueFor(v.title + v.sku), "rounded-[1.25rem] border border-graphite-200 p-3.5 sm:p-4")} data-testid="variant-row">
                      <div className="flex items-start gap-3.5">
                        <div className="flex h-[4.5rem] w-[4.5rem] shrink-0 flex-col items-center justify-center rounded-2xl bg-hue-soft text-hue-ink" data-testid="variant-on-hand">
                          {v.trackStock ? (
                            <>
                              <strong className={cx("font-extrabold leading-7 tracking-tight tabular", String(v.onHand).length > 3 ? "text-lg" : "text-2xl")}>{v.onHand}</strong>
                              <span className="text-xs font-medium">on hand</span>
                            </>
                          ) : (
                            <span className="px-1 text-center text-xs font-semibold">Not tracked</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="break-words font-bold text-navy-900">{v.title}</span>
                            <code className="break-all rounded-full bg-graphite-100 px-2 py-0.5 font-mono text-xs">{v.sku}</code>
                          </div>
                          <div className="mt-0.5 break-words text-sm text-graphite-700">
                            {Object.entries(v.optionValues).map(([k, val]) => `${k}: ${val}`).join(" · ") || "No options"}
                            {" · "}
                            {v.priceOverrideMinor === null ? "Base price" : formatMinor(v.priceOverrideMinor, currency)}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-3">
                            <StatusBadge meta={stockLevelMeta[level]} />
                            {v.trackStock && <Shelf units={v.onHand} className="max-sm:hidden" />}
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-col gap-2">
                        {canWrite && v.trackStock && (
                          <Fold summary="Adjust stock" icon="inventory">
                            <AdjustStockForm storeId={store.id} variantId={v.id} sku={v.sku} />
                          </Fold>
                        )}
                        {v.trackStock && (
                          <Fold summary={`Stock history (${history.length})`} icon="pending">
                            {history.length === 0 ? (
                              <p className="text-sm text-graphite-700">No stock movements yet.</p>
                            ) : (
                              <ul className="flex flex-col gap-1.5">
                                {history.map((m) => (
                                  <li key={m.id} className="flex items-center gap-3 rounded-xl bg-white px-3 py-2 text-sm">
                                    <span className={cx("flex h-9 min-w-11 shrink-0 items-center justify-center rounded-full px-2 font-bold tabular", m.delta > 0 ? "bg-success-50 text-success-700" : m.delta < 0 ? "bg-danger-50 text-danger-700" : "bg-graphite-100 text-graphite-700")}>
                                      <span className="sr-only">Change </span>{m.delta > 0 ? `+${m.delta}` : m.delta}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                      <span className="block break-words text-graphite-900">{m.reason}{m.note ? `, ${m.note}` : ""}</span>
                                      <span className="block text-xs text-graphite-600">{formatDateTime(m.createdAt, store.timezone)}</span>
                                    </span>
                                    <span className="shrink-0 text-right text-xs text-graphite-600"><strong className="text-sm text-navy-900 tabular">{m.onHandAfter}</strong> after</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </Fold>
                        )}
                        {canWrite && !archived && (
                          <Fold summary="Edit variant" icon="settings">
                            <EditVariantForm
                              storeId={store.id}
                              currency={currency}
                              variant={{
                                id: v.id,
                                sku: v.sku,
                                title: v.title,
                                options: Object.entries(v.optionValues).map(([k, val]) => `${k}: ${val}`).join(", "),
                                price: v.priceOverrideMinor === null ? "" : minorToMajorString(v.priceOverrideMinor, currency),
                                weightGrams: v.weightGrams === null ? "" : String(v.weightGrams),
                                trackStock: v.trackStock,
                                allowNegative: v.allowNegative,
                              }}
                            />
                            <div className="mt-4 border-t border-graphite-200 pt-4"><ArchiveVariantForm storeId={store.id} variantId={v.id} /></div>
                          </Fold>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {archivedVariants.length > 0 && (
              <Fold summary={`Archived variants (${archivedVariants.length})`} icon="layers" className="mt-3">
                <ul className="flex flex-col gap-2" data-testid="archived-variants">
                  {archivedVariants.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-sm">
                      <span className="min-w-0 break-words">{v.title} <code className="break-all font-mono text-xs text-graphite-700">{v.sku}</code></span>
                      {canWrite && !archived && <RestoreVariantForm storeId={store.id} variantId={v.id} />}
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
            {canWrite && !archived && (
              <div className="mt-4 rounded-[1.25rem] border-2 border-dashed border-graphite-300 p-4">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-navy-900"><Icon name="add" size="sm" className="text-hue-ink" /> Add a variant</h3>
                <AddVariantForm storeId={store.id} productId={product.id} currency={currency} />
              </div>
            )}
          </Panel>

          <Panel id="photos" title="Photos" icon="preview" aside={`${images.length} of ${MAX_PRODUCT_IMAGES}`}>
            <ProductPhotos
              storeId={store.id}
              productId={product.id}
              images={images}
              variants={variants.map((v) => ({ id: v.id, title: v.title }))}
              canEdit={canMedia}
              maxImages={MAX_PRODUCT_IMAGES}
            />
          </Panel>

          <Panel id="details" title="Details" icon="page">
            <ProductForm
              storeId={store.id}
              currency={currency}
              categories={categories.map((c) => ({ id: c.id, name: c.name }))}
              readOnly={!canWrite}
              defaults={{
                productId: product.id,
                stamp: product.updatedAt.toISOString(),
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
          </Panel>

          {extras && (Object.keys(extras.attributes ?? {}).length > 0 || (extras.features ?? []).length > 0) && (
            <Panel title="Details you confirmed" icon="success" hue="hue-green">
              <dl className="flex flex-wrap gap-2">
                {Object.entries(extras.attributes ?? {}).map(([k, v]) => (
                  <div key={k} className="rounded-2xl bg-hue-soft px-3.5 py-2">
                    <dt className="text-xs font-medium text-hue-ink">{studio.copyAttributes.find((a) => a.key === k)?.label ?? k}</dt>
                    <dd className="break-words text-sm font-semibold text-navy-900">{v}</dd>
                  </div>
                ))}
              </dl>
              {(extras.features ?? []).length > 0 && (
                <ul className="mt-3 flex flex-col gap-1.5 text-sm text-graphite-900">
                  {(extras.features ?? []).map((f) => <li key={f} className="flex gap-2"><Icon name="check" size="sm" className="mt-1 text-hue-ink" />{f}</li>)}
                </ul>
              )}
            </Panel>
          )}

          {studio.addOns.some((a) => a.key === "apparel_size_guide") && (
            <Panel title="Size guide" icon="checklist" hue="hue-violet">
              <SizeGuideForm storeId={store.id} productId={product.id} canEdit={canWrite && !archived} guide={extras?.sizeGuide ?? null} />
            </Panel>
          )}

          {canWrite && (
            <div className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-graphite-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="min-w-0">
                <h2 className="font-bold text-navy-900">{archived ? "Archived product" : "Archive"}</h2>
                <p className="mt-0.5 text-sm text-graphite-700">
                  {archived
                    ? "Archived products are hidden from the default list. Restoring returns it as a draft."
                    : "Hide this product from the default list. Stock history and audit records are kept."}
                </p>
              </div>
              <ArchiveProductForm storeId={store.id} productId={product.id} archived={archived} stamp={product.updatedAt.toISOString()} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
