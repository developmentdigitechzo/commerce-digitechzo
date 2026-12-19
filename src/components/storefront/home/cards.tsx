import Link from "next/link";
import { formatMinor } from "@/lib/money";
import { SF_COPY } from "@/lib/design/copy";
import type { PublicProductCard } from "@/server/modules/storefront";
import type { CardExtras } from "@/server/modules/home-data";
import { Price, StockNote } from "../parts";
import { cx, LetterPanel, Label, type R } from "./common";

const NO_EXTRAS: CardExtras = { colours: [], sizes: [], isNew: false };

/**
 * Pack-driven product card. `portrait_detail` (Apparel): 4:5 tile, "New" tag inside the window, colour count and
 * sizes taken from the real variants. `plain`: compact square tile. Ratings are never shown (no reviews exist).
 */
export function DesignCard({ product, r, className, priority }: { product: PublicProductCard; r: R; className?: string; priority?: boolean }) {
  const { pack, ctx, data } = r;
  const e = data.extras[product.slug] ?? NO_EXTRAS;
  const soldOut = product.availability === "sold_out";
  const detail = pack.productCard.style === "portrait_detail";
  void priority;
  const meta: string[] = [];
  if (pack.productCard.showColourCount && e.colours.length > 0) meta.push(SF_COPY.colours(e.colours.length));
  const sizes = pack.productCard.showSizes && e.sizes.length > 0 ? e.sizes.slice(0, 6).join(" · ") : "";
  return (
    <li className={cx("group min-w-0", className)} data-testid="product-card">
      <Link
        href={ctx.href(`/products/${product.slug}`)}
        className="block rounded-sf"
        aria-label={`${product.name}, ${formatMinor(product.priceMinor, product.currency)}, ${product.stockLabel}`}
      >
        <div className={cx("relative transition-opacity duration-200 motion-reduce:transition-none", soldOut && "opacity-60")}>
          <LetterPanel name={product.name} aspect={pack.productCard.aspect} />
          {detail && e.isNew && !soldOut && (
            <span className="absolute left-2 top-2 bg-sf-bg px-2 py-1 text-xs font-medium text-sf-text" style={{ letterSpacing: "var(--sf-track-label)" }}>
              {SF_COPY.newTag}
            </span>
          )}
        </div>
        <div className="mt-3 flex flex-col gap-0.5">
          <span className="break-words text-sm font-medium leading-snug text-sf-text group-hover:underline sm:text-base">{product.name}</span>
          <span className="text-sm text-sf-text">
            <Price minor={product.priceMinor} currency={product.currency} from={product.hasPriceRange} />
          </span>
          {detail && (meta.length > 0 || sizes) && (
            <span className="text-xs text-sf-muted">
              {meta.join(" · ")}
              {meta.length > 0 && sizes ? " · " : ""}
              {sizes && SF_COPY.sizes(sizes)}
            </span>
          )}
          {product.availability !== "in_stock" && <StockNote availability={product.availability} label={product.stockLabel} />}
        </div>
      </Link>
    </li>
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
    <div role="region" aria-label={SF_COPY.scrollRegion(label)} tabIndex={0} className="-mx-4 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6 [scrollbar-width:thin]" data-testid="card-rail">
      <ul className="flex snap-x snap-mandatory gap-3 sm:gap-5">
        {items.map((p) => (
          <DesignCard key={p.slug} product={p} r={r} className="w-[44%] shrink-0 snap-start sm:w-[30%] md:w-[23%]" />
        ))}
      </ul>
    </div>
  );
}

export { Label };
