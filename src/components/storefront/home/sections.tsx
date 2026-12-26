import Link from "@/components/link";
import { Icon } from "@/components/icons";
import { SF_COPY } from "@/lib/design/copy";
import type { HomeSectionConfig } from "@/lib/design/types";
import type { PublicCategory, PublicProductCard } from "@/server/modules/storefront";
import { MoreLink, Price, sfPrimary } from "../parts";
import { CategoryBlob, CategoryPoster, categoryPhoto, railClass } from "../category-tile";
import { ProductArt } from "../product-art";
import { HeroStage } from "../views";
import { CardGrid, CardRail, DesignCard } from "./cards";
import { ConfiguredCta, cx, H1_STYLE, H2_STYLE, Heading, Label, LetterPanel, SectionBox, type R } from "./common";

type S = HomeSectionConfig;

const catHref = (r: R, c: PublicCategory) => r.ctx.href(`/shop?category=${encodeURIComponent(c.slug)}`);
const orderedCategories = (r: R, s: S): PublicCategory[] => {
  const picked = s.content.categorySlugs ?? [];
  if (picked.length === 0) return r.data.categories.slice(0, 8);
  return picked.map((slug) => r.data.categories.find((c) => c.slug === slug)).filter((c): c is PublicCategory => Boolean(c));
};
/** Photos the hero may use: real product photos only. */
const heroPhotos = (r: R) => r.data.latest.flatMap((p) => (p.image ? [p.image] : []));
const photoFor = (r: R, slug: string) => categoryPhoto(slug, [...(r.data.byCategory[slug] ?? []), ...r.data.latest]);
const richestThree = (r: R) => [...r.data.categories].sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name)).slice(0, 3);

/* ----------------------------------------------------------------- hero */

export function HeroSection({ s, r }: { s: S; r: R }) {
  const { pack, ctx, data } = r;
  const c = s.content;
  const title = c.headline?.trim() || r.storeName;
  const showStore = title !== r.storeName;
  const compact = pack.mobile.compactHero;
  const h1Style = H1_STYLE;
  let variant = s.variant;
  if (variant === "trio" && data.categories.length < 3) variant = "statement";
  const spotlight = variant === "spotlight" ? ((c.productSlugs?.[0] && data.chosen[c.productSlugs[0]]) || data.latest[0] || null) : null;
  if (variant === "spotlight" && !spotlight) variant = "statement";

  const copy = (align: "left" | "center") => (
    <div className={cx("stagger min-w-0", align === "center" && "mx-auto max-w-2xl text-center")}>
      {showStore && <Label pack={pack}>{r.storeName}</Label>}
      <h1 id="sf-hero" className={cx("font-sf-display text-sf-text", showStore && "mt-3")} style={h1Style} data-testid="hero-title">
        {title}
      </h1>
      {c.body && <p className={cx("mt-4 max-w-xl text-sf-muted", align === "center" && "mx-auto")} style={{ fontSize: "var(--sf-fs-lead)" }}>{c.body}</p>}
      <div className={cx("mt-7 flex flex-wrap gap-3", align === "center" && "justify-center")}>
        <ConfiguredCta ctx={ctx} content={c} />
      </div>
    </div>
  );

  if (variant === "fullbleed")
    return (
      <SectionBox type="hero" variant="fullbleed" labelledBy="sf-hero" className="relative -mx-4 -mt-4 overflow-hidden bg-[linear-gradient(150deg,var(--sf-surface),color-mix(in_oklab,var(--sf-accent)_34%,var(--sf-bg)))] px-4 py-10 sm:-mx-6 sm:-mt-8 sm:px-10 sm:py-20">
        <span aria-hidden="true" className="absolute -bottom-28 -left-16 size-72 rounded-full bg-[color-mix(in_oklab,var(--sf-primary)_9%,transparent)]" />
        <div className="relative grid items-center gap-6 md:grid-cols-[1.35fr_1fr]">
          {copy("left")}
          <HeroStage photos={heroPhotos(r)} className="mx-auto w-3/5 max-w-sm animate-rise-in md:w-full" />
        </div>
      </SectionBox>
    );
  if (variant === "statement")
    return (
      <SectionBox type="hero" variant="statement" labelledBy="sf-hero" className="relative -mx-4 -mt-4 overflow-hidden bg-sf-surface px-4 py-14 sm:mx-0 sm:mt-0 sm:rounded-sf sm:px-10 sm:py-24">
        <span aria-hidden="true" className="absolute -left-10 -top-10 size-32 animate-float overflow-hidden rounded-[58%_42%_55%_45%/48%_56%_44%_52%] sm:left-6 sm:top-8 sm:size-44"><ProductArt name={r.storeName} /></span>
        <span aria-hidden="true" className="absolute -bottom-12 -right-10 size-36 animate-float overflow-hidden rounded-[44%_56%_48%_52%/56%_44%_56%_44%] [animation-delay:-2.5s] sm:bottom-8 sm:right-6 sm:size-48"><ProductArt name={`${r.storeName} two`} /></span>
        <div className="relative mx-auto max-w-2xl rounded-sf bg-[color-mix(in_oklab,var(--sf-surface)_82%,transparent)] py-4">{copy("center")}</div>
      </SectionBox>
    );
  if (variant === "offer")
    return (
      <SectionBox type="hero" variant="offer" labelledBy="sf-hero" className="relative -mx-4 -mt-4 overflow-hidden bg-sf-primary px-4 py-9 text-sf-on-primary sm:mx-0 sm:mt-0 sm:rounded-sf sm:px-10 sm:py-14">
        <Ornament />
        <div className="relative mx-auto flex max-w-4xl flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0">
            {showStore && <span className="block text-xs opacity-80" style={{ letterSpacing: "var(--sf-track-label)" }}>{r.storeName}</span>}
            <h1 id="sf-hero" className="font-sf-display" style={{ fontSize: "var(--sf-fs-h2)", letterSpacing: "var(--sf-track-display)" }} data-testid="hero-title">
              {title}
            </h1>
            {c.body && <p className="mt-1 text-sm opacity-90">{c.body}</p>}
          </div>
          <ConfiguredCta ctx={ctx} content={c} variant="inverse" className="shrink-0" />
        </div>
      </SectionBox>
    );
  if (variant === "trio") {
    const three = richestThree(r);
    return (
      <SectionBox type="hero" variant="trio" labelledBy="sf-hero">
        <div className="mb-8">{copy("left")}</div>
        <ul className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5" data-testid="hero-trio">
          {three.map((cat) => (
            <li key={cat.slug} className="first:col-span-2 sm:first:col-span-1">
              <CategoryPoster category={cat} href={catHref(r, cat)} photo={photoFor(r, cat.slug)} tall />
            </li>
          ))}
        </ul>
      </SectionBox>
    );
  }
  if (variant === "spotlight" && spotlight)
    return (
      <SectionBox type="hero" variant="spotlight" labelledBy="sf-hero" className="grid items-center gap-8 rounded-sf bg-[linear-gradient(150deg,var(--sf-surface),color-mix(in_oklab,var(--sf-accent)_30%,var(--sf-bg)))] p-5 sm:p-10 md:grid-cols-2">
        <div className="stagger min-w-0 max-md:order-2">
          <Label pack={pack}>{SF_COPY.heroSpotlightLabel}</Label>
          <h1 id="sf-hero" className="mt-3 font-sf-display text-sf-text" style={h1Style} data-testid="hero-title">
            {c.headline?.trim() || spotlight.name}
          </h1>
          {c.body && <p className="mt-4 max-w-md text-sf-muted" style={{ fontSize: "var(--sf-fs-lead)" }}>{c.body}</p>}
          <p className="mt-4 text-3xl font-bold text-sf-text">
            <Price minor={spotlight.priceMinor} currency={spotlight.currency} from={spotlight.hasPriceRange} />
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href={ctx.href(`/products/${spotlight.slug}`)} className={sfPrimary}>
              {SF_COPY.viewProduct} <Icon name="next" size="sm" />
            </Link>
            <ConfiguredCta ctx={ctx} content={c} variant="outline" />
          </div>
        </div>
        <div className="group mx-auto w-full max-w-sm animate-rise-in"><LetterPanel name={spotlight.name} image={spotlight.image} aspect={pack.productCard.aspect} large className="shadow-e3" /></div>
      </SectionBox>
    );
  // split (default)
  return (
    <SectionBox type="hero" variant="split" labelledBy="sf-hero" className="relative -mx-4 -mt-4 overflow-hidden bg-[linear-gradient(165deg,var(--sf-surface),color-mix(in_oklab,var(--sf-accent)_24%,var(--sf-bg)))] px-4 py-8 sm:mx-0 sm:mt-0 sm:rounded-sf sm:px-10 sm:py-12">
      <div className={cx("relative grid items-center gap-4 md:grid-cols-[1.25fr_1fr] md:gap-12", compact && "max-md:grid-cols-[1fr_7.5rem]")}>
        {copy("left")}
        <HeroStage photos={heroPhotos(r)} className={cx("w-full max-w-md animate-rise-in justify-self-center", compact && "max-md:-mr-3 max-md:w-[calc(100%+.75rem)] max-md:self-start")} />
      </div>
    </SectionBox>
  );
}

/** Soft circles that give flat colour bands some depth. */
function Ornament() {
  return (
    <>
      <span aria-hidden="true" className="absolute -right-10 -top-16 size-48 rounded-full bg-sf-accent opacity-25" />
      <span aria-hidden="true" className="absolute -bottom-20 left-1/3 size-36 animate-float rounded-full border-[16px] border-sf-accent opacity-20" />
    </>
  );
}

/* --------------------------------------------------------- category nav */

export function CategoryNavSection({ s, r }: { s: S; r: R }) {
  const cats = orderedCategories(r, s);
  if (cats.length === 0) return null;
  const heading = s.content.headline?.trim();
  const scroll = r.pack.mobile.categoryScroll;
  return (
    <SectionBox type="category_nav" variant={s.variant} labelledBy={heading ? "sf-cats" : undefined}>
      {heading && <Heading id="sf-cats">{heading}</Heading>}
      {s.variant === "circles" && (
        <ul className={cx("stagger", scroll ? railClass : "flex flex-wrap gap-5 sm:gap-8")} data-testid="category-circles">
          {cats.map((c, i) => (
            <li key={c.slug} className="shrink-0">
              <CategoryBlob large category={c} index={i} href={catHref(r, c)} photo={photoFor(r, c.slug)} />
            </li>
          ))}
        </ul>
      )}
      {(s.variant === "tiles" || s.variant === "with_counts") && (
        <ul className={cx("stagger grid grid-cols-2 gap-3 sm:gap-4", cats.length % 4 === 0 ? "md:grid-cols-4" : cats.length % 5 === 0 ? "md:grid-cols-5" : "md:grid-cols-3")} data-testid="category-tiles">
          {cats.map((c) => (
            // An odd last tile takes the full row on phones instead of leaving a hole.
            <li key={c.slug} className="max-md:last:odd:col-span-2 max-md:last:odd:[&>a]:aspect-[8/3]">
              <CategoryPoster category={c} href={catHref(r, c)} photo={photoFor(r, c.slug)} showCount={s.variant === "with_counts"} />
            </li>
          ))}
        </ul>
      )}
      {s.variant === "text_list" && (
        <ul className="divide-y divide-sf-border border-y border-sf-border" data-testid="category-list">
          {cats.map((c) => (
            <li key={c.slug}>
              <Link href={catHref(r, c)} className="group flex min-h-20 items-center gap-4 py-3 font-sf-display text-xl text-sf-text hover:underline">
                <span aria-hidden="true" className="size-14 shrink-0 overflow-hidden rounded-full transition-transform duration-300 ease-spring group-hover:rotate-12"><ProductArt name={c.name} /></span>
                <span className="min-w-0 flex-1 break-words">{c.name}</span>
                <Icon name="next" size="sm" className="shrink-0 text-sf-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionBox>
  );
}

/* ----------------------------------------------------- product sections */

function viewAll(r: R, s: S) {
  const cta = s.content;
  if (cta.ctaLabel && cta.ctaHref) return <ConfiguredCta ctx={r.ctx} content={cta} variant="quiet" />;
  return (
    <MoreLink href={r.ctx.href("/shop")}>{SF_COPY.viewAll}</MoreLink>
  );
}

function ProductSectionFrame({ s, r, id, defaultHeading, items, children }: { s: S; r: R; id: string; defaultHeading: string; items: PublicProductCard[]; children: React.ReactNode }) {
  if (items.length === 0) return null;
  return (
    <SectionBox type={s.key} variant={s.variant} labelledBy={id}>
      <Heading id={id} action={viewAll(r, s)}>
        {s.content.headline?.trim() || defaultHeading}
      </Heading>
      {children}
    </SectionBox>
  );
}

export function FeaturedSection({ s, r }: { s: S; r: R }) {
  const picked = (s.content.productSlugs ?? []).map((slug) => r.data.chosen[slug]).filter((p): p is PublicProductCard => Boolean(p));
  const items = (picked.length > 0 ? picked : r.data.latest).slice(0, 8);
  const label = s.content.headline?.trim() || "Featured products";
  return (
    <ProductSectionFrame s={s} r={r} id="sf-featured" defaultHeading="Featured products" items={items}>
      {s.variant === "rail" ? (
        <CardRail items={items} r={r} label={label} />
      ) : s.variant === "lookbook" && items.length >= 3 ? (
        <div className="grid gap-6 lg:grid-cols-2 lg:gap-10" data-testid="lookbook">
          <ul>
            <DesignCard product={items[0]!} r={r} />
          </ul>
          <CardGrid items={items.slice(1, 5)} r={{ ...r, pack: { ...r.pack, mobile: { ...r.pack.mobile, productColumns: 2 } } }} cols={3} />
        </div>
      ) : (
        <CardGrid items={items} r={r} />
      )}
    </ProductSectionFrame>
  );
}

export function CollectionSection({ s, r }: { s: S; r: R }) {
  const slug = s.content.categorySlugs?.[0];
  const cat = slug ? r.data.categories.find((c) => c.slug === slug) : undefined;
  const items = (slug ? r.data.byCategory[slug] : undefined) ?? [];
  if (!cat) return null;
  const href = r.ctx.href(`/shop?category=${encodeURIComponent(cat.slug)}`);
  return (
    <SectionBox type="collection_grid" variant={s.variant} labelledBy="sf-collection">
      <Heading
        id="sf-collection"
        action={
          <MoreLink href={href}>{s.content.ctaLabel?.trim() || SF_COPY.viewAll}</MoreLink>
        }
      >
        {s.content.headline?.trim() || cat.name}
      </Heading>
      {items.length === 0 ? null : s.variant === "list" ? (
        <ul className="divide-y divide-sf-border border-y border-sf-border" data-testid="collection-list">
          {items.map((p) => (
            <li key={p.slug} data-testid="product-card">
              <Link href={r.ctx.href(`/products/${p.slug}`)} className="flex min-h-16 items-center gap-4 py-3" aria-label={`${p.name}, ${p.stockLabel}`}>
                <LetterPanel name={p.name} image={p.image} aspect="1 / 1" className="!w-16 shrink-0 sm:!w-20" />
                <span className="min-w-0 flex-1 break-words text-sf-text hover:underline">{p.name}</span>
                <span className="shrink-0 font-bold text-sf-text"><Price minor={p.priceMinor} currency={p.currency} from={p.hasPriceRange} /></span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <CardGrid items={items} r={r} staggered={s.variant === "staggered"} />
      )}
    </SectionBox>
  );
}

export function NewArrivalsSection({ s, r }: { s: S; r: R }) {
  const items = r.data.newArrivals;
  return (
    <ProductSectionFrame s={s} r={r} id="sf-new" defaultHeading="New arrivals" items={items}>
      {s.variant === "rail" ? <CardRail items={items} r={r} label={s.content.headline?.trim() || "New arrivals"} /> : <CardGrid items={items} r={r} />}
    </ProductSectionFrame>
  );
}

export function BestSellersSection({ s, r }: { s: S; r: R }) {
  const items = r.data.bestSellers;
  return (
    <ProductSectionFrame s={s} r={r} id="sf-best" defaultHeading="Best sellers" items={items}>
      {s.variant === "ranked" ? (
        <ol className="divide-y divide-sf-border border-y border-sf-border" data-testid="best-ranked">
          {items.slice(0, 5).map((p, i) => (
            <li key={p.slug} data-testid="product-card">
              <Link href={r.ctx.href(`/products/${p.slug}`)} className="group flex min-h-20 items-center gap-4 py-3" aria-label={`${SF_COPY.rankLabel(i + 1)}: ${p.name}`}>
                <span className="w-8 shrink-0 text-center font-sf-display text-4xl text-sf-accent-text" aria-hidden="true">{i + 1}</span>
                <LetterPanel name={p.name} image={p.image} aspect="1 / 1" className="!w-16 shrink-0" />
                <span className="min-w-0 flex-1 break-words text-sf-text hover:underline">{p.name}</span>
                <span className="shrink-0 font-bold"><Price minor={p.priceMinor} currency={p.currency} from={p.hasPriceRange} /></span>
              </Link>
            </li>
          ))}
        </ol>
      ) : s.variant === "rail" ? (
        <CardRail items={items} r={r} label={s.content.headline?.trim() || "Best sellers"} />
      ) : (
        <CardGrid items={items} r={r} />
      )}
    </ProductSectionFrame>
  );
}

/* ------------------------------------------------------ message sections */

export function PromoSection({ s, r }: { s: S; r: R }) {
  const c = s.content;
  if (!c.headline?.trim()) return null;
  const text = (inverse: boolean) => (
    <div className="min-w-0">
      <h2 id="sf-promo" className="font-sf-display" style={{ fontSize: "var(--sf-fs-h3)", letterSpacing: "var(--sf-track-display)" }}>
        {c.headline}
      </h2>
      {c.body && <p className={cx("mt-1 text-sm", inverse ? "opacity-90" : "text-sf-muted")}>{c.body}</p>}
    </div>
  );
  if (s.variant === "band")
    return (
      <SectionBox type="promo_banner" variant="band" labelledBy="sf-promo" className="relative -mx-4 overflow-hidden bg-sf-primary px-4 py-9 text-sf-on-primary sm:mx-0 sm:rounded-sf sm:px-10 sm:py-12">
        <Ornament />
        <div className="relative mx-auto flex max-w-4xl flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          {text(true)}
          <ConfiguredCta ctx={r.ctx} content={c} variant="inverse" className="shrink-0" />
        </div>
      </SectionBox>
    );
  if (s.variant === "card")
    return (
      <SectionBox type="promo_banner" variant="card" labelledBy="sf-promo" className="flex flex-col items-start justify-between gap-4 rounded-sf border-2 border-dashed border-sf-primary bg-sf-surface p-6 text-sf-text sm:flex-row sm:items-center sm:p-8">
        {text(false)}
        <ConfiguredCta ctx={r.ctx} content={c} className="shrink-0" />
      </SectionBox>
    );
  return (
    <SectionBox type="promo_banner" variant="outline" labelledBy="sf-promo" className="border-y border-sf-border py-8 text-center text-sf-text">
      {text(false)}
      <div className="mt-4"><ConfiguredCta ctx={r.ctx} content={c} variant="outline" /></div>
    </SectionBox>
  );
}

export function StorySection({ s, r }: { s: S; r: R }) {
  const c = s.content;
  const body = c.body?.trim() || r.data.aboutTeaser;
  if (!body) return null;
  const title = c.headline?.trim() || "Our story";
  const cta = <ConfiguredCta ctx={r.ctx} content={c} variant="outline" />;
  if (s.variant === "split_quote")
    return (
      <SectionBox type="brand_story" variant="split_quote" labelledBy="sf-story" className="relative grid gap-6 rounded-sf bg-[color-mix(in_oklab,var(--sf-accent)_16%,var(--sf-bg))] px-5 py-9 sm:px-10 sm:py-14 md:grid-cols-[1fr_1.3fr] md:gap-14">
        <h2 id="sf-story" className="font-sf-display text-sf-text" style={{ fontSize: "var(--sf-fs-h2)", lineHeight: 1.2 }}>{title}</h2>
        <div>
          <p className="whitespace-pre-line text-base leading-relaxed text-sf-text sm:text-lg">{body}</p>
          <div className="mt-5">{cta}</div>
        </div>
      </SectionBox>
    );
  if (s.variant === "centered")
    return (
      <SectionBox type="brand_story" variant="centered" labelledBy="sf-story" className="mx-auto max-w-2xl text-center">
        <h2 id="sf-story" className="font-sf-display text-sf-text" style={H2_STYLE}>{title}</h2>
        <span className="mx-auto mt-3 block h-1 w-12 rounded-full bg-sf-accent" aria-hidden="true" />
        <p className="mt-5 whitespace-pre-line text-base leading-relaxed text-sf-text">{body}</p>
        <div className="mt-5">{cta}</div>
      </SectionBox>
    );
  return (
    <SectionBox type="brand_story" variant="text" labelledBy="sf-story" className="max-w-2xl">
      <Heading id="sf-story">{title}</Heading>
      <p className="whitespace-pre-line text-base leading-relaxed text-sf-text">{body}</p>
      <div className="mt-4">{cta}</div>
    </SectionBox>
  );
}

export function TrustSection({ s, r }: { s: S; r: R }) {
  const facts = r.data.trustFacts;
  if (facts.length === 0) return null;
  const heading = s.content.headline?.trim() || SF_COPY.trustItems;
  const item = (f: (typeof facts)[number]) =>
    f.href ? (
      <Link href={r.ctx.href(f.href)} className="inline-flex min-h-11 items-center text-sm text-sf-text underline-offset-2 hover:underline">{f.label}</Link>
    ) : (
      <span className="inline-flex min-h-11 items-center text-sm text-sf-text">{f.label}</span>
    );
  return (
    <SectionBox type="trust" variant={s.variant} labelledBy="sf-trust" className="rounded-sf bg-sf-surface px-5 py-7 sm:px-8 sm:py-10">
      <h2 id="sf-trust" className="mb-3 font-sf-display text-sf-text" style={{ fontSize: "var(--sf-fs-h3)" }}>{heading}</h2>
      {s.variant === "icons_row" ? (
        <ul className="stagger grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map((f) => (
            <li key={f.id} className="flex items-center gap-3">
              <span aria-hidden="true" className="inline-flex size-9 shrink-0 -rotate-6 items-center justify-center rounded-[38%] bg-[color-mix(in_oklab,var(--sf-accent)_42%,var(--sf-bg))] text-sf-text"><Icon name="check" size="sm" /></span>
              {item(f)}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="flex flex-col">
          {facts.map((f) => (
            <li key={f.id}>{item(f)}</li>
          ))}
        </ul>
      )}
    </SectionBox>
  );
}
