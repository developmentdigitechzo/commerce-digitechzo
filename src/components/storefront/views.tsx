import Link from "@/components/link";
import { Icon } from "@/components/icons";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { SECTION_LABELS, type SectionConfig } from "@/lib/storefront-themes";
import type { PublicThemeConfig } from "@/server/modules/storefront";
import type { ViewData } from "./load";
import { AddToCart } from "./commerce/add-to-cart";
import { WishlistToggle } from "./account/wishlist-toggle";
import { EmptyState, MoreLink, PageBody, PageTitle, PlaceholderTile, Price, ProductGrid, SectionHeading, SfButtonLink, SfImage, StockNote, sfPrimary, type SfContext, type SfImageData } from "./parts";
import { CategoryBlob, CategoryPoster, categoryPhoto, railClass } from "./category-tile";
import { TryOn } from "./commerce/try-on";
import { EmptyScene, HeroScene } from "./scenes";
import { themeStyleVars } from "@/lib/storefront-themes";

const cx = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(" ");

/* ---------------------------------------------------------------- home */

export function HomeView({ ctx, theme, view }: { ctx: SfContext; theme: PublicThemeConfig; view: Extract<ViewData, { kind: "home" }> }) {
  const sections = theme.sections.filter((s) => s.visible);
  const empty = view.latest.length === 0;
  return (
    <div className="flex flex-col gap-9 sm:gap-16">
      <Hero ctx={ctx} tagline={theme.tagline} view={view} />
      {empty ? <EmptyStorefront /> : sections.map((s) => <HomeSection key={s.key} section={s} ctx={ctx} view={view} />)}
    </div>
  );
}

/** Up to three real product photos fanned out like cards; without photos the bag scene takes the stage. */
export function HeroStage({ photos, className }: { photos: SfImageData[]; className?: string }) {
  if (photos.length < 2) return <HeroScene className={className} />;
  const place = ["left-[4%] top-[16%] w-[50%] -rotate-[9deg] [animation-delay:-2s]", "right-[3%] top-[6%] w-[46%] rotate-[8deg] [animation-delay:-3.4s]", "bottom-[4%] left-[27%] w-[50%] rotate-[-2deg]"];
  return (
    <div className={cx("relative aspect-square", className)} aria-hidden="true">
      <span className="absolute inset-[6%] rounded-full bg-[color-mix(in_oklab,var(--sf-accent)_38%,var(--sf-bg))]" />
      <span className="absolute inset-0 animate-spin-slow rounded-full border-2 border-dashed border-[color-mix(in_oklab,var(--sf-primary)_45%,transparent)]" />
      {photos.slice(0, 3).map((p, i) => (
        <span key={p.src} className={cx("absolute", place[i])}>
          <span className="block animate-float [animation-delay:inherit]">
            <SfImage image={{ ...p, alt: "" }} sizes="16rem" priority aspect="1 / 1" className="border-4 border-sf-bg shadow-e3" />
          </span>
        </span>
      ))}
    </div>
  );
}

function Hero({ ctx, tagline, view }: { ctx: SfContext; tagline: string; view: Extract<ViewData, { kind: "home" }> }) {
  const empty = view.latest.length === 0;
  const photos = view.latest.flatMap((p) => (p.image ? [p.image] : []));
  return (
    <section
      aria-labelledby="sf-hero"
      className="relative -mx-4 -mt-4 overflow-hidden bg-[linear-gradient(160deg,var(--sf-surface),color-mix(in_oklab,var(--sf-accent)_26%,var(--sf-bg)))] px-4 pb-10 pt-7 sm:mx-0 sm:mt-0 sm:rounded-[calc(var(--sf-radius)*1.6)] sm:px-12 sm:py-10"
    >
      <span aria-hidden="true" className="absolute -bottom-24 -left-16 size-56 rounded-full bg-[color-mix(in_oklab,var(--sf-primary)_9%,transparent)]" />
      <div className="relative grid grid-cols-[1fr_8.25rem] items-center gap-2 sm:grid-cols-[1.25fr_1fr] sm:gap-8">
        <div className="stagger min-w-0">
          {tagline && <p className="mb-2 max-w-full break-words text-xs font-bold uppercase tracking-[0.14em] text-sf-accent-text sm:text-sm">{ctx.storeName}</p>}
          <h1 id="sf-hero" className="break-words font-sf-display text-[2rem] leading-[1.02] text-sf-text sm:text-5xl lg:text-[4.25rem]" data-testid="hero-title">
            {tagline || ctx.storeName}
          </h1>
          {!empty && (
            <div className="mt-5 sm:mt-8">
              <SfButtonLink href={ctx.href("/shop")} className="!rounded-full !px-5 whitespace-nowrap max-[380px]:!px-4 max-[380px]:!gap-1 shadow-e3 sm:min-h-14 sm:!px-8 sm:text-base">
                Shop the collection <Icon name="next" size="sm" />
              </SfButtonLink>
            </div>
          )}
        </div>
        <HeroStage photos={photos} className="-mr-3 w-[calc(100%+.75rem)] animate-rise-in justify-self-end sm:mr-0 sm:w-full sm:max-w-sm" />
      </div>
    </section>
  );
}

function EmptyStorefront() {
  return <EmptyState testId="storefront-empty" scene="soon" title="Products are on their way" body="This store is setting up its first products. Please check back soon." />;
}

function HomeSection({ section, ctx, view }: { section: SectionConfig; ctx: SfContext; view: Extract<ViewData, { kind: "home" }> }) {
  if (section.key === "featured_categories") {
    if (view.categories.length === 0) return null;
    const cats = view.categories.slice(0, 12);
    const link = (slug: string) => ctx.href(`/shop?category=${encodeURIComponent(slug)}`);
    return (
      <section aria-labelledby="sf-cats">
        <SectionHeading>
          <span id="sf-cats">{SECTION_LABELS.featured_categories.label}</span>
        </SectionHeading>
        {cats.length <= 3 ? (
          <ul className={cx("stagger grid gap-3 sm:gap-5", cats.length === 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2", cats.length === 3 && "md:grid-cols-3 [&>li:first-child]:col-span-2 md:[&>li:first-child]:col-span-1")}>
            {cats.map((c) => (
              <li key={c.slug}><CategoryPoster category={c} href={link(c.slug)} photo={categoryPhoto(c.slug, view.latest)} /></li>
            ))}
          </ul>
        ) : (
          <ul className={cx(railClass, "stagger")}>
            {cats.map((c, i) => (
              <li key={c.slug} className="shrink-0 snap-start scroll-ml-4"><CategoryBlob large category={c} index={i} href={link(c.slug)} photo={categoryPhoto(c.slug, view.latest)} /></li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  if (section.key === "product_grid") {
    return (
      <section aria-labelledby="sf-latest">
        <SectionHeading action={<MoreLink href={ctx.href("/shop")}>View all</MoreLink>}>
          <span id="sf-latest">{SECTION_LABELS.product_grid.label}</span>
        </SectionHeading>
        <ProductGrid items={view.latest} ctx={ctx} />
      </section>
    );
  }
  if (!view.aboutTeaser) return null;
  return (
    <section aria-labelledby="sf-about" className="reveal relative overflow-hidden rounded-[calc(var(--sf-radius)*1.4)] bg-sf-primary px-5 py-8 text-sf-on-primary sm:px-12 sm:py-14">
      <span aria-hidden="true" className="absolute -right-10 -top-14 size-44 rounded-full bg-sf-accent opacity-25" />
      <span aria-hidden="true" className="absolute -bottom-16 right-24 size-32 rounded-full border-[14px] border-sf-accent opacity-25" />
      <div className="relative max-w-2xl">
        <h2 id="sf-about" className="font-sf-display text-2xl sm:text-4xl">Our story</h2>
        <p className="mt-3 text-base leading-relaxed sm:text-lg">{view.aboutTeaser}</p>
        <Link href={ctx.href("/pages/about")} className="on-primary mt-5 inline-flex min-h-11 items-center gap-1 rounded-full bg-sf-on-primary px-5 text-sm font-semibold text-sf-primary transition-transform duration-200 ease-spring active:scale-95">
          Read more <Icon name="next" size="sm" />
        </Link>
      </div>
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
      <div className="flex items-end justify-between gap-4">
        <PageTitle>{title}</PageTitle>
        {result.items.length > 0 && (
          <p className="shrink-0 rounded-full bg-sf-surface px-3 py-1.5 text-sm font-medium text-sf-text" data-testid="result-count" aria-live="polite">
            {result.total} {result.total === 1 ? "product" : "products"}
          </p>
        )}
      </div>

      {categories.length > 0 && (
        <nav aria-label="Categories">
          <ul className={cx(railClass, "stagger")}>
            <li className="shrink-0">
              <Link href={shopHref(ctx, { q, sort, min, max })} aria-current={!category ? "true" : undefined} className="group flex w-20 flex-col items-center gap-2 rounded-sf sm:w-28">
                <span className={cx("flex size-[4.75rem] items-center justify-center rounded-full bg-sf-surface text-sf-primary transition-transform duration-300 ease-spring group-hover:-translate-y-1 group-active:scale-90 motion-reduce:transform-none sm:size-24", !category && "ring-[3px] ring-sf-primary ring-offset-[3px] ring-offset-sf-bg")}>
                  <Icon name="overview" size="lg" />
                </span>
                <span className={cx("text-center text-xs leading-tight sm:text-sm", !category ? "font-bold" : "font-medium")}>All</span>
              </Link>
            </li>
            {categories.map((c, i) => (
              <li key={c.slug} className="shrink-0">
                <CategoryBlob category={c} index={i} href={shopHref(ctx, { q, sort, min, max, category: c.slug })} active={c.slug === category} photo={categoryPhoto(c.slug, result.items)} />
              </li>
            ))}
          </ul>
        </nav>
      )}

      <form action={ctx.href("/shop")} method="get" role="search" className="grid grid-cols-[1.1fr_1.1fr_1.7fr_auto] items-end gap-x-1.5 gap-y-2 rounded-[calc(var(--sf-radius)*1.2)] bg-sf-surface p-3 sm:p-4 md:grid-cols-[1fr_6rem_6rem_11rem_auto] md:gap-3">
        {category && <input type="hidden" name="category" value={category} />}
        <div className="col-span-4 md:col-span-1">
          <label htmlFor="shop-q" className="mb-1 block px-1 text-xs font-semibold text-sf-muted max-md:sr-only">Search</label>
          <div className="group/s relative">
            <Icon name="search" size="sm" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sf-primary transition-transform duration-300 ease-spring group-focus-within/s:-rotate-12 group-focus-within/s:scale-125" />
            <input id="shop-q" name="q" type="search" enterKeyHint="search" defaultValue={q} maxLength={80} placeholder="Search products" className={cx(filterField, "!pl-10")} />
          </div>
        </div>
        <fieldset className="col-span-2 grid grid-cols-2 gap-1.5 md:gap-3" data-testid="price-filter">
          <legend className="sr-only">Price range in {ctx.currency}</legend>
          <div>
            <label htmlFor="shop-min" className="mb-1 block whitespace-nowrap px-0.5 text-[11px] font-semibold md:px-1 md:text-xs text-sf-muted">Min price</label>
            <input id="shop-min" name="min" inputMode="decimal" defaultValue={min} maxLength={12} placeholder="0" className={filterField} />
          </div>
          <div>
            <label htmlFor="shop-max" className="mb-1 block whitespace-nowrap px-0.5 text-[11px] font-semibold md:px-1 md:text-xs text-sf-muted">Max price</label>
            <input id="shop-max" name="max" inputMode="decimal" defaultValue={max} maxLength={12} placeholder="Any" className={filterField} />
          </div>
        </fieldset>
        <div className="min-w-0">
          <label htmlFor="shop-sort" className="mb-1 block px-1 text-xs font-semibold text-sf-muted">Sort by</label>
          <select id="shop-sort" name="sort" defaultValue={sort} className={cx(filterField, "max-md:!px-1.5 max-md:text-[15px]")}>
            {Object.entries(SORT_LABELS).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>
        </div>
        <button type="submit" className={cx(sfPrimary, "!min-h-11 !rounded-full max-md:!px-3")}>Apply</button>
      </form>

      {result.items.length === 0 && result.total > 0 ? (
        <EmptyState testId="shop-past-end" scene="search" title="No more products" body="This page is past the end of the list." action={<SfButtonLink href={shopHref(ctx, { q, category, sort, min, max })} variant="outline">Go to the first page</SfButtonLink>} />
      ) : result.items.length === 0 ? (
        <EmptyState
          testId="shop-empty"
          scene={filtered ? "search" : "soon"}
          title={filtered ? "No products match" : "No products yet"}
          body={filtered ? "Try a different search or clear the filters." : "This store is setting up its first products. Please check back soon."}
          action={filtered ? <SfButtonLink href={ctx.href("/shop")} variant="outline">Clear filters</SfButtonLink> : undefined}
        />
      ) : (
        <>
          <ProductGrid items={result.items} ctx={ctx} />
          {result.totalPages > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t border-sf-border pt-5">
              {result.page > 1 ? (
                <Link rel="prev" href={shopHref(ctx, { q, category, sort, min, max, page: result.page - 1 })} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-sf-surface px-4 text-sm font-semibold text-sf-text transition-transform duration-200 ease-spring active:scale-95">
                  <Icon name="prev" size="sm" /> Previous
                </Link>
              ) : (
                <span />
              )}
              <span className="text-sm text-sf-muted">Page {result.page} of {result.totalPages}</span>
              {result.page < result.totalPages ? (
                <Link rel="next" href={shopHref(ctx, { q, category, sort, min, max, page: result.page + 1 })} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-sf-surface px-4 text-sm font-semibold text-sf-text transition-transform duration-200 ease-spring active:scale-95">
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

const filterField = "h-11 w-full rounded-full border border-sf-border bg-sf-bg px-2.5 text-base md:px-4 text-sf-text placeholder:text-sf-muted md:text-sm";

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
    <article className="grid gap-2 sm:gap-6 md:grid-cols-2 md:gap-12" data-testid="product-page">
      <div className="group -mx-4 -mt-4 animate-fade-in sm:mx-auto sm:mt-0 sm:w-full sm:max-w-md md:sticky md:top-24 md:self-start">
        {mainImage ? (
          <div className="flex flex-col gap-3" data-testid="product-gallery">
            <SfImage image={mainImage} size="hero" sizes="(min-width: 768px) 28rem, 100vw" priority className="max-sm:!aspect-[5/4] max-sm:!rounded-none md:!aspect-square" />
            {otherImages.length > 0 && (
              <ul className="stagger grid grid-cols-4 gap-2 px-4 sm:px-0" aria-label="More photos">
                {otherImages.map((img) => (
                  <li key={img.src}>
                    <a href={img.src.replace(/\/\d+$/, "/1600")} target="_blank" rel="noopener" className="block rounded-sf transition-transform duration-200 ease-spring hover:-translate-y-1 active:scale-95" aria-label={`Open photo: ${img.alt}`}>
                      <SfImage image={img} sizes="7rem" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <PlaceholderTile name={product.name} size="hero" caption="Product photo not added yet" className="max-sm:!aspect-[3/2] max-sm:!rounded-none" />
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
          <h1 className="break-words font-sf-display text-[1.9rem] leading-[1.1] text-sf-text sm:text-5xl" data-testid="product-title">{product.name}</h1>
          <p className="mt-3 text-3xl font-bold tracking-tight text-sf-text" data-testid="product-price">
            <span key={selected.id} className="inline-block animate-pop"><Price minor={selected.priceMinor} currency={product.currency} /></span>
            {multi && product.variants.some((v) => v.priceMinor !== selected.priceMinor) && (
              <span className="ml-2 text-sm font-normal tracking-normal text-sf-muted">for this option</span>
            )}
          </p>
          <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-sf-surface px-3 py-1.5">
            <span aria-hidden="true" className={cx("size-2 rounded-full", selected.availability === "sold_out" ? "bg-sf-muted" : "bg-sf-primary", selected.availability === "low_stock" && "animate-twinkle")} />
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
                        "inline-flex min-h-12 min-w-12 items-center justify-center rounded-sf border-2 px-4 text-sm font-semibold transition-transform duration-200 ease-spring active:scale-90 motion-reduce:transform-none",
                        active ? "on-primary animate-pop border-sf-primary bg-sf-primary text-sf-on-primary" : "border-sf-border bg-sf-bg text-sf-text hover:bg-sf-surface",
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
          <ul className="grid gap-2 text-base text-sf-text" data-testid="product-features">
            {extras.features.map((f) => (
              <li key={f} className="flex items-start gap-3 break-words">
                <span aria-hidden="true" className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--sf-accent)_40%,var(--sf-bg))] text-sf-text"><Icon name="check" size="sm" /></span>
                <span className="min-w-0">{f}</span>
              </li>
            ))}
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
    <article className="mx-auto max-w-2xl animate-rise-in">
      <PageTitle className="mb-7 mt-2">{view.page.title}</PageTitle>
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

/** Neutral on purpose: a store that is not open yet shows nothing about itself, not even its theme. */
export function ClosedView() {
  return <QuietPage title="This store is not open yet" body="Please check back soon." />;
}

export function QuietPage({ title, body, scene = "sleeping" }: { title: string; body: string; scene?: "sleeping" | "search" }) {
  return (
    <main className="sf-root flex min-h-dvh items-center justify-center bg-sf-surface px-6 text-center text-sf-text" style={themeStyleVars("classic") as React.CSSProperties}>
      <div className="stagger flex flex-col items-center">
        <EmptyScene kind={scene} className="h-48 w-64" />
        <h1 className="mt-6 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        <p className="mt-2 text-base text-sf-muted">{body}</p>
      </div>
    </main>
  );
}
