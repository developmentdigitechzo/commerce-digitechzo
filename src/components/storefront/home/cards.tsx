import { SF_COPY } from "@/lib/design/copy";
import type { PublicProductCard } from "@/server/modules/storefront";
import type { CardExtras } from "@/server/modules/home-data";
import { CardFrame } from "../parts";
import { cx, Label, type R } from "./common";

const NO_EXTRAS: CardExtras = { colours: [], sizes: [], isNew: false };

/**
 * Pack-driven product card. `portrait_detail` (Apparel): 4:5 tile, "New" tag inside the window, colour count and
 * sizes taken from the real variants. `plain`: compact square tile. Ratings are never shown (no reviews exist).
 */
export function DesignCard({ product, r, className }: { product: PublicProductCard; r: R; className?: string }) {
  const { pack, ctx, data } = r;
  const e = data.extras[product.slug] ?? NO_EXTRAS;
  const soldOut = product.availability === "sold_out";
  const detail = pack.productCard.style === "portrait_detail";
  const meta: string[] = [];
  if (pack.productCard.showColourCount && e.colours.length > 0) meta.push(SF_COPY.colours(e.colours.length));
  const sizes = pack.productCard.showSizes && e.sizes.length > 0 ? e.sizes.slice(0, 6).join(" · ") : "";
  return (
    <CardFrame
      product={product}
      ctx={ctx}
      aspect={pack.productCard.aspect}
      className={className}
      badge={
        detail && e.isNew && !soldOut ? (
          <span className="inline-block -rotate-3 animate-pop rounded-[calc(var(--sf-radius)*.5)] bg-sf-bg px-2.5 py-1 text-xs font-bold text-sf-text shadow-e1" style={{ letterSpacing: "var(--sf-track-label)" }}>{SF_COPY.newTag}</span>
        ) : undefined
      }
      meta={
        detail && (meta.length > 0 || sizes) ? (
          <span className="text-xs text-sf-muted">
            {meta.join(" · ")}
            {meta.length > 0 && sizes ? " · " : ""}
            {sizes && SF_COPY.sizes(sizes)}
          </span>
        ) : undefined
      }
    />
  );
}

/** Cards in a pack-aware grid: 2 columns on phones (pack.mobile.productColumns), up to 4 on desktop. */
export function CardGrid({ items, r, cols = 4, staggered = false }: { items: PublicProductCard[]; r: R; cols?: 3 | 4; staggered?: boolean }) {
  const mobile = r.pack.mobile.productColumns === 1 ? "grid-cols-1" : "grid-cols-2";
  const wide = cols === 3 ? "md:grid-cols-3" : "md:grid-cols-3 lg:grid-cols-4";
  const gap = r.pack.spacing.cards === "tight" ? "gap-x-2 gap-y-6 sm:gap-x-4" : r.pack.spacing.cards === "roomy" ? "gap-x-4 gap-y-10 sm:gap-x-7" : "gap-x-3 gap-y-8 sm:gap-x-5";
  return (
    <ul className={cx("grid", mobile, wide, gap, staggered && "md:[&>li:nth-child(even)]:mt-10")} data-testid="product-grid">
      {items.map((p) => (
        <DesignCard key={p.slug} product={p} r={r} />
      ))}
    </ul>
  );
}

/** One sideways-scrolling row. A real scroll region: focusable, labelled, snap points, next card peeks in. */
export function CardRail({ items, r, label }: { items: PublicProductCard[]; r: R; label: string }) {
  return (
    <div role="region" aria-label={SF_COPY.scrollRegion(label)} tabIndex={0} className="-mx-4 overflow-x-auto px-4 pb-5 sm:-mx-6 sm:px-6 [scrollbar-width:thin]" data-testid="card-rail">
      <ul className="stagger flex snap-x gap-3 sm:gap-5">
        {items.map((p) => (
          <DesignCard key={p.slug} product={p} r={r} className="w-[42%] shrink-0 scroll-ml-4 snap-start sm:w-[30%] md:w-[23%]" />
        ))}
      </ul>
    </div>
  );
}

export { Label };
