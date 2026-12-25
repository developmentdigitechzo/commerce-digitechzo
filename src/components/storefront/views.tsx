import Link from "next/link";
import { Icon } from "@/components/icons";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { SECTION_LABELS, type SectionConfig } from "@/lib/storefront-themes";
import type { PublicThemeConfig } from "@/server/modules/storefront";
import type { ViewData } from "./load";
import { AddToCart } from "./commerce/add-to-cart";
import { WishlistToggle } from "./account/wishlist-toggle";
import { PageBody, PlaceholderTile, Price, ProductGrid, SectionHeading, SfButtonLink, SfImage, StockNote, type SfContext } from "./parts";
import { TryOn } from "./commerce/try-on";

const cx = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(" ");

/* ---------------------------------------------------------------- home */

export function HomeView({ ctx, theme, view }: { ctx: SfContext; theme: PublicThemeConfig; view: Extract<ViewData, { kind: "home" }> }) {
  const sections = theme.sections.filter((s) => s.visible);
  const empty = view.latest.length === 0;
  return (
    <div className="flex flex-col gap-14 sm:gap-20">
      <Hero ctx={ctx} tagline={theme.tagline} empty={empty} />
      {empty ? (
        <EmptyStorefront />
      ) : (
        sections.map((s) => <HomeSection key={s.key} section={s} ctx={ctx} view={view} />)
      )}
    </div>
  );
}

function Hero({ ctx, tagline, empty }: { ctx: SfContext; tagline: string; empty: boolean }) {
  return (
    <section aria-labelledby="sf-hero" className="grid items-center gap-8 rounded-sf border border-sf-border bg-sf-surface px-5 py-10 sm:px-10 sm:py-14 md:grid-cols-[1.4fr_1fr]">
      <div className="min-w-0">
        <span className="mb-4 block h-0.5 w-12 bg-sf-accent" aria-hidden="true" />
        <h1 id="sf-hero" className="font-sf-display text-4xl leading-[1.1] text-sf-text sm:text-5xl lg:text-6xl" data-testid="hero-title">
          {tagline || ctx.storeName}
        </h1>
        {tagline && <p className="mt-3 max-w-full break-words text-sm uppercase tracking-[0.2em] text-sf-accent-text">{ctx.storeName}</p>}
        {!empty && (
          <div className="mt-7 flex flex-wrap gap-3">
            <SfButtonLink href={ctx.href("/shop")}>
              Shop the collection <Icon name="next" size="sm" />
            </SfButtonLink>
          </div>
        )}
      </div>
      <div className="hidden justify-self-end md:block md:w-56 lg:w-64" aria-hidden="true">
        <PlaceholderTile name={ctx.storeName} size="hero" />
      </div>
    </section>
  );
}

function EmptyStorefront() {
  return (
    <section className="rounded-sf border border-dashed border-sf-border px-6 py-14 text-center" data-testid="storefront-empty">
      <h2 className="font-sf-display text-2xl text-sf-text">Products are on their way</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-sf-muted">This store is setting up its first products. Please check back soon.</p>
    </section>
  );
}

function HomeSection({ section, ctx, view }: { section: SectionConfig; ctx: SfContext; view: Extract<ViewData, { kind: "home" }> }) {
  if (section.key === "featured_categories") {
    if (view.categories.length === 0) return null;
    return (
      <section aria-labelledby="sf-cats">
        <SectionHeading>
          <span id="sf-cats">{SECTION_LABELS.featured_categories.label}</span>
        </SectionHeading>
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {view.categories.slice(0, 6).map((c) => (
            <li key={c.slug}>
              <Link
                href={ctx.href(`/shop?category=${encodeURIComponent(c.slug)}`)}
                className="flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-sf border border-sf-border bg-sf-bg px-4 py-3 transition-colors hover:bg-sf-surface motion-reduce:transition-none sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5 sm:py-4"
              >
                <span className="break-words font-sf-display text-lg text-sf-text">{c.name}</span>
                <span className="text-xs text-sf-muted">
                  {c.productCount} {c.productCount === 1 ? "product" : "products"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (section.key === "product_grid") {
    return (
      <section aria-labelledby="sf-latest">
        <SectionHeading
          action={
            <Link href={ctx.href("/shop")} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-sf-text hover:underline">
              View all <Icon name="next" size="sm" />
            </Link>
          }
        >
          <span id="sf-latest">{SECTION_LABELS.product_grid.label}</span>
        </SectionHeading>
        <ProductGrid items={view.latest} ctx={ctx} />
      </section>
    );
  }
  if (!view.aboutTeaser) return null;
  return (
    <section aria-labelledby="sf-about" className="max-w-2xl">
      <SectionHeading>
        <span id="sf-about">Our story</span>
      </SectionHeading>
      <p className="text-base leading-relaxed text-sf-text">{view.aboutTeaser}</p>
      <Link href={ctx.href("/pages/about")} className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-sf-text hover:underline">
        Read more <Icon name="next" size="sm" />
      </Link>
    </section>
  );
}

/* ---------------------------------------------------------------- shop */

const SORT_LABELS = { newest: "Newest", price_asc: "Price: low to high", price_desc: "Price: high to low", name: "Name" } as const;

function shopHref(ctx: SfContext, p: { q?: string; category?: string; sort?: string; page?: number; min?: string; max?: string }) {
  const qs = new URLSearchParams();
  if (p.q) qs.set("q", p.q);
  if (p.min) qs.set("min", p.min);
  if (p.max) qs.set("max", p.max);
  if (p.category) qs.set("category", p.category);
  if (p.sort && p.sort !== "newest") qs.set("sort", p.sort);
  if (p.page && p.page > 1) qs.set("page", String(p.page));
  const s = qs.toString();
  return ctx.href(`/shop${s ? `?${s}` : ""}`);
}

export function ShopView({ ctx, view }: { ctx: SfContext; view: Extract<ViewData, { kind: "shop" }> }) {
  const { result, categories, q, category, sort, minPrice: min, maxPrice: max } = view;
  const activeCat = categories.find((c) => c.slug === category);
  const filtered = Boolean(q || category || min || max);
  const title = activeCat ? activeCat.name : "Shop";
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-sf-display text-3xl text-sf-text sm:text-4xl">{title}</h1>
        <span className="mt-2 block h-0.5 w-10 bg-sf-accent" aria-hidden="true" />
      </div>

      <form action={ctx.href("/shop")} method="get" role="search" className="flex flex-col gap-3 sm:flex-row sm:items-end">
        {category && <input type="hidden" name="category" value={category} />}
        <div className="flex-1">
          <label htmlFor="shop-q" className="mb-1 block text-xs font-medium text-sf-muted">Search</label>
          <div className="relative">
            <Icon name="search" size="sm" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sf-muted" />
            <input id="shop-q" name="q" type="search" defaultValue={q} maxLength={80} placeholder="Search products" className="min-h-11 w-full rounded-sf border border-sf-border bg-sf-bg pl-9 pr-3 text-sm text-sf-text placeholder:text-sf-muted" />
          </div>
        </div>
        <fieldset className="flex items-end gap-2" data-testid="price-filter">
          <legend className="sr-only">Price range in {ctx.currency}</legend>
          <div className="w-full sm:w-24">
            <label htmlFor="shop-min" className="mb-1 block text-xs font-medium text-sf-muted">Min price</label>
            <input id="shop-min" name="min" inputMode="decimal" defaultValue={min} maxLength={12} placeholder="0" className="min-h-11 w-full rounded-sf border border-sf-border bg-sf-bg px-3 text-base text-sf-text placeholder:text-sf-muted sm:text-sm" />
          </div>
          <div className="w-full sm:w-24">
            <label htmlFor="shop-max" className="mb-1 block text-xs font-medium text-sf-muted">Max price</label>
            <input id="shop-max" name="max" inputMode="decimal" defaultValue={max} maxLength={12} placeholder="Any" className="min-h-11 w-full rounded-sf border border-sf-border bg-sf-bg px-3 text-base text-sf-text placeholder:text-sf-muted sm:text-sm" />
          </div>
        </fieldset>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="shop-sort" className="mb-1 block text-xs font-medium text-sf-muted">Sort by</label>
            <select id="shop-sort" name="sort" defaultValue={sort} className="min-h-11 w-full rounded-sf border border-sf-border bg-sf-bg px-3 text-sm text-sf-text sm:w-52">
              {Object.entries(SORT_LABELS).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="on-primary inline-flex min-h-11 items-center justify-center rounded-sf bg-sf-primary px-5 text-sm font-medium text-sf-on-primary hover:opacity-90">
            Apply
          </button>
        </div>
      </form>

      {categories.length > 0 && (
        <nav aria-label="Categories">
          <ul className="flex flex-wrap gap-2">
            <li>
              <CategoryChip href={shopHref(ctx, { q, sort, min, max })} active={!category}>All</CategoryChip>
            </li>
            {categories.map((c) => (
              <li key={c.slug}>
                <CategoryChip href={shopHref(ctx, { q, sort, min, max, category: c.slug })} active={c.slug === category}>{c.name}</CategoryChip>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {result.items.length === 0 ? (
        <div className="rounded-sf border border-dashed border-sf-border px-6 py-12 text-center" data-testid="shop-empty">
          <h2 className="font-sf-display text-xl text-sf-text">{filtered ? "No products match" : "No products yet"}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-sf-muted">
            {filtered ? "Try a different search or clear the filters." : "This store is setting up its first products. Please check back soon."}
          </p>
          {filtered && (
            <Link href={ctx.href("/shop")} className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-sf-text underline">
              Clear filters
            </Link>
          )}
        </div>
      ) : (
        <>
          <p className="text-sm text-sf-muted" data-testid="result-count" aria-live="polite">
            {result.total} {result.total === 1 ? "product" : "products"}
          </p>
          <ProductGrid items={result.items} ctx={ctx} />
          {result.totalPages > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t border-sf-border pt-5">
              {result.page > 1 ? (
                <Link rel="prev" href={shopHref(ctx, { q, category, sort, min, max, page: result.page - 1 })} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-sf-text hover:underline">
                  <Icon name="prev" size="sm" /> Previous
                </Link>
              ) : (
                <span />
              )}
              <span className="text-sm text-sf-muted">Page {result.page} of {result.totalPages}</span>
              {result.page < result.totalPages ? (
                <Link rel="next" href={shopHref(ctx, { q, category, sort, min, max, page: result.page + 1 })} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-sf-text hover:underline">
                  Next <Icon name="next" size="sm" />
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}

function CategoryChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cx(
        "inline-flex min-h-11 items-center rounded-full border px-4 text-sm sm:min-h-9",
        active ? "on-primary border-sf-primary bg-sf-primary text-sf-on-primary" : "border-sf-border bg-sf-bg text-sf-text hover:bg-sf-surface",
      )}
    >
      {children}
    </Link>
  );
}

/* ------------------------------------------------------------- product */

export function ProductView({ ctx, view }: { ctx: SfContext; view: Extract<ViewData, { kind: "product" }> }) {
  const { product, variantId } = view;
  const selected = product.variants.find((v) => v.id === variantId) ?? product.variants[0]!;
  const multi = product.variants.length > 1;
  const paragraphs = product.description.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const images = product.images ?? [];
  // A photo tagged for the chosen option leads; otherwise the merchant's main photo.
  const mainImage = images.find((i) => i.variantId === selected.id) ?? images.find((i) => !i.variantId) ?? images[0];
  const otherImages = images.filter((i) => i !== mainImage).slice(0, 8);
  const extras = product.extras;
  return (
    <article className="grid gap-8 md:grid-cols-2 md:gap-12" data-testid="product-page">
      <div className="mx-auto w-full max-w-md md:sticky md:top-6 md:self-start">
        {mainImage ? (
          <div className="flex flex-col gap-3" data-testid="product-gallery">
            <SfImage image={mainImage} size="hero" sizes="(min-width: 768px) 28rem, 100vw" priority />
            {otherImages.length > 0 && (
              <ul className="grid grid-cols-4 gap-2" aria-label="More photos">
                {otherImages.map((img) => (
                  <li key={img.src}>
                    <a href={img.src.replace(/\/\d+$/, "/1600")} target="_blank" rel="noopener" className="block rounded-sf" aria-label={`Open photo: ${img.alt}`}>
                      <SfImage image={img} sizes="7rem" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <PlaceholderTile name={product.name} size="hero" caption="Product photo not added yet" />
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <nav aria-label="Breadcrumb" className="text-xs text-sf-muted">
          <ol className="flex flex-wrap items-center gap-1">
            <li><Link href={ctx.href("/shop")} className="inline-flex min-h-11 items-center hover:underline sm:min-h-8">Shop</Link></li>
            {product.category && (
              <>
                <li aria-hidden="true">/</li>
                <li><Link href={ctx.href(`/shop?category=${encodeURIComponent(product.category.slug)}`)} className="inline-flex min-h-11 items-center hover:underline sm:min-h-8">{product.category.name}</Link></li>
              </>
            )}
          </ol>
        </nav>
        <div>
          <h1 className="break-words font-sf-display text-3xl leading-tight text-sf-text sm:text-4xl" data-testid="product-title">{product.name}</h1>
          <p className="mt-3 text-xl text-sf-text" data-testid="product-price">
            <Price minor={selected.priceMinor} currency={product.currency} />
            {multi && product.variants.some((v) => v.priceMinor !== selected.priceMinor) && (
              <span className="ml-2 text-sm text-sf-muted">for this option</span>
            )}
          </p>
          <p className="mt-1">
            <StockNote availability={selected.availability} label={selected.stockLabel} className="text-sm" />
          </p>
        </div>

        {multi && (
          <fieldset className="min-w-0">
            <legend className="mb-2 text-sm font-medium text-sf-text">Options</legend>
            <ul className="flex flex-wrap gap-2" data-testid="variant-options">
              {product.variants.map((v) => {
                const active = v.id === selected.id;
                return (
                  <li key={v.id}>
                    <Link
                      href={ctx.href(`/products/${product.slug}?variant=${v.id}`)}
                      replace
                      scroll={false}
                      aria-current={active ? "true" : undefined}
                      className={cx(
                        "inline-flex min-h-11 items-center rounded-sf border px-4 text-sm",
                        active ? "on-primary border-sf-primary bg-sf-primary text-sf-on-primary" : "border-sf-border bg-sf-bg text-sf-text hover:bg-sf-surface",
                        v.availability === "sold_out" && !active && "text-sf-muted line-through",
                      )}
                    >
                      {v.title}
                      <span className="sr-only">, {formatMinor(v.priceMinor, product.currency)}, {v.stockLabel}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
        {Object.keys(selected.options).length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {Object.entries(selected.options).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-sf-muted">{k}</dt>
                <dd className="text-sf-text">{v}</dd>
              </div>
            ))}
          </dl>
        )}

        <AddToCart
          key={selected.id}
          slug={ctx.slug}
          cartHref={ctx.href("/cart")}
          variantId={selected.id}
          soldOut={selected.availability === "sold_out"}
          left={selected.left}
          mode={ctx.preview ? "preview" : view.ordering === "no_payment" ? "no_payment" : "open"}
        />

        {view.tryOn && !ctx.preview && <TryOn slug={ctx.slug} productSlug={product.slug} productName={product.name} resultLabel={view.tryOn.resultLabel} />}
        {!ctx.preview && (
          <WishlistToggle variant="page" slug={ctx.slug} productSlug={product.slug} productName={product.name} loginHref={ctx.href(`/account/login?next=${encodeURIComponent(`/products/${product.slug}`)}`)} />
        )}

        {paragraphs.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-sf-border pt-5 text-base leading-relaxed text-sf-text">
            {paragraphs.map((p, i) => (
              <p key={i} className="break-words whitespace-pre-line">{p}</p>
            ))}
          </div>
        )}

        {extras && extras.features.length > 0 && (
          <ul className="list-disc pl-5 text-base leading-relaxed text-sf-text" data-testid="product-features">
            {extras.features.map((f) => <li key={f} className="break-words">{f}</li>)}
          </ul>
        )}
        {extras && extras.attributes.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-sf-border pt-5 text-sm" data-testid="product-attributes">
            {extras.attributes.map((a) => (
              <div key={a.label} className="contents">
                <dt className="text-sf-muted">{a.label}</dt>
                <dd className="break-words text-sf-text">{a.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {extras?.sizeGuide && (
          <details className="border-t border-sf-border pt-4" data-testid="size-guide">
            <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-sf-text">Size guide ({extras.sizeGuide.unit})</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[16rem] text-left text-sm text-sf-text">
                <thead>
                  <tr>
                    <th scope="col" className="py-1 pr-3 font-medium">Size</th>
                    {extras.sizeGuide.measures.map((m) => <th key={m} scope="col" className="py-1 pr-3 font-medium">{m}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {extras.sizeGuide.rows.map((r) => (
                    <tr key={r.size} className="border-t border-sf-border">
                      <th scope="row" className="py-1 pr-3 font-medium">{r.size}</th>
                      {extras.sizeGuide!.measures.map((m, i) => <td key={m} className="py-1 pr-3 tabular-nums">{r.values[i] || "–"}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {extras.sizeGuide.note && <p className="mt-2 text-xs text-sf-muted">{extras.sizeGuide.note}</p>}
          </details>
        )}
      </div>
    </article>
  );
}

/* ---------------------------------------------------------------- page */

export function ContentPageView({ view }: { view: Extract<ViewData, { kind: "page" }> }) {
  return (
    <article className="mx-auto max-w-2xl">
      <h1 className="font-sf-display text-3xl text-sf-text sm:text-4xl">{view.page.title}</h1>
      <span className="mb-6 mt-2 block h-0.5 w-10 bg-sf-accent" aria-hidden="true" />
      <PageBody body={view.page.body} />
    </article>
  );
}

/** JSON-LD for a product, built only from real data (no images or ratings are invented). */
export function productJsonLd(args: { url: string | null; view: Extract<ViewData, { kind: "product" }>; description: string }) {
  const { product } = args.view;
  const availability = product.availability === "sold_out" ? "https://schema.org/OutOfStock" : "https://schema.org/InStock";
  const low = minorToMajorString(product.priceMinor, product.currency);
  const offers =
    product.maxPriceMinor !== product.priceMinor
      ? { "@type": "AggregateOffer", priceCurrency: product.currency, lowPrice: low, highPrice: minorToMajorString(product.maxPriceMinor, product.currency), offerCount: product.variants.length, availability }
      : { "@type": "Offer", priceCurrency: product.currency, price: low, availability, ...(args.url ? { url: args.url } : {}) };
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    ...(args.description ? { description: args.description } : {}),
    offers,
  };
}

/** Serialises JSON-LD safely for an inline script (`<` escaped so it can never close the tag). */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export function ClosedView() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-graphite-50 px-6 text-center">
      <div>
        <h1 className="text-xl font-semibold text-graphite-900">This store is not open yet</h1>
        <p className="mt-2 text-sm text-graphite-700">Please check back soon.</p>
      </div>
    </main>
  );
}
