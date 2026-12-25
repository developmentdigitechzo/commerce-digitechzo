import Link from "next/link";
import type { ReactNode } from "react";
import { formatMinor } from "@/lib/money";
import { parsePageBody } from "@/lib/page-body";
import type { Availability, PublicProductCard } from "@/server/modules/storefront";
import { WishlistToggle } from "./account/wishlist-toggle";

const cx = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(" ");

/** Storefront-wide context passed to every view. `href()` is mode-aware (host, path or preview). */
export interface SfContext {
  storeName: string;
  slug: string;
  currency: string;
  basePath: string;
  href: (path: string) => string;
  /** Merchant preview: ordering is switched off. */
  preview?: boolean;
}

/** The serializable part of SfContext: what a server component may pass to a client component. */
export type SfClientContext = Omit<SfContext, "href">;

export function makeHref(basePath: string) {
  return (path: string) => {
    const p = path.startsWith("/") ? path : `/${path}`;
    if (p === "/") return basePath || "/";
    return `${basePath}${p}`;
  };
}

export function monogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  // Array.from keeps emoji and other astral characters whole (no lone surrogates).
  const first = (w: string | undefined) => Array.from(w ?? "")[0] ?? "";
  const letters = words.length > 1 ? `${first(words[0])}${first(words[1])}` : Array.from(words[0] ?? "?").slice(0, 2).join("");
  return letters.toUpperCase();
}

/**
 * Typographic placeholder for a product without a photo: its initials on a tinted tile. Never a fake photo.
 */
export function PlaceholderTile({ name, size = "card", caption }: { name: string; size?: "card" | "hero"; caption?: string }) {
  return (
    <div
      className={cx("relative flex w-full items-center justify-center overflow-hidden rounded-sf border border-sf-border bg-sf-surface", size === "hero" ? "aspect-square md:aspect-[4/5]" : "aspect-[4/5]")}
      aria-hidden="true"
    >
      <div className="absolute inset-2 rounded-sf border border-sf-accent/60" />
      <span className={cx("font-sf-display font-normal tracking-wide text-sf-accent-text/70", size === "hero" ? "text-7xl sm:text-8xl" : "text-4xl sm:text-5xl")}>
        {monogram(name)}
      </span>
      {caption && <span className="absolute bottom-4 px-3 text-center text-xs text-sf-muted">{caption}</span>}
    </div>
  );
}

/** The fields of a stored product photo the storefront needs (structural, so client components can use it). */
export interface SfImageData {
  alt: string;
  width: number;
  height: number;
  src: string;
  srcSet: string;
}

/**
 * A real product photo. Width and height are always set, so the page does not jump while it loads.
 * The frame keeps the same shape as the placeholder tile; the photo is fitted inside it, never cropped.
 */
export function SfImage({ image, size = "card", sizes, priority }: { image: SfImageData; size?: "card" | "hero" | "free"; sizes: string; priority?: boolean }) {
  /* eslint-disable-next-line @next/next/no-img-element -- renditions are pre-sized on upload; the optimizer is not used */
  const img = <img src={image.src} srcSet={image.srcSet} sizes={sizes} alt={image.alt} width={image.width} height={image.height} loading={priority ? "eager" : "lazy"} decoding="async" className={size === "free" ? "h-auto w-full rounded-sf" : "h-full w-full object-contain"} data-testid="product-image" />;
  if (size === "free") return img;
  return (
    <div className={cx("relative w-full overflow-hidden rounded-sf border border-sf-border bg-sf-surface", size === "hero" ? "aspect-square md:aspect-[4/5]" : "aspect-[4/5]")}>{img}</div>
  );
}

export function Price({ minor, currency, from, className }: { minor: number; currency: string; from?: boolean; className?: string }) {
  return (
    <span className={cx("tabular-nums", className)}>
      {from && <span className="mr-1 text-sf-muted">From</span>}
      {formatMinor(minor, currency)}
    </span>
  );
}

export function StockNote({ availability, label, className }: { availability: Availability; label: string; className?: string }) {
  const tone = availability === "sold_out" ? "text-sf-muted" : availability === "low_stock" ? "text-sf-accent-text" : "text-sf-muted";
  return <span className={cx("font-medium", className ?? "text-xs", tone)}>{label}</span>;
}

export function ProductCard({ product, ctx }: { product: PublicProductCard; ctx: SfContext }) {
  const soldOut = product.availability === "sold_out";
  return (
    <li className="group relative min-w-0" data-testid="product-card">
      {!ctx.preview && <WishlistToggle slug={ctx.slug} productSlug={product.slug} productName={product.name} loginHref={ctx.href(`/account/login?next=${encodeURIComponent("/account/wishlist")}`)} />}
      <Link href={ctx.href(`/products/${product.slug}`)} className="block rounded-sf" aria-label={`${product.name}, ${formatMinor(product.priceMinor, product.currency)}, ${product.stockLabel}`}>
        <div className={cx("transition-opacity duration-200 motion-reduce:transition-none", soldOut && "opacity-60")}>
          {product.image ? <SfImage image={product.image} sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw" /> : <PlaceholderTile name={product.name} />}
        </div>
        <div className="mt-3 flex flex-col gap-0.5">
          <span className="break-words text-sm font-medium leading-snug text-sf-text group-hover:underline sm:text-base">{product.name}</span>
          <span className="text-sm text-sf-text">
            <Price minor={product.priceMinor} currency={product.currency} from={product.hasPriceRange} />
          </span>
          {product.availability !== "in_stock" && <StockNote availability={product.availability} label={product.stockLabel} />}
        </div>
      </Link>
    </li>
  );
}

export function ProductGrid({ items, ctx }: { items: PublicProductCard[]; ctx: SfContext }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 md:grid-cols-3 lg:grid-cols-4" data-testid="product-grid">
      {items.map((p) => (
        <ProductCard key={p.slug} product={p} ctx={ctx} />
      ))}
    </ul>
  );
}

/** Section heading with a short accent rule. */
export function SectionHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <h2 className="font-sf-display text-2xl leading-tight text-sf-text sm:text-3xl">
        {children}
        <span className="mt-2 block h-0.5 w-10 bg-sf-accent" aria-hidden="true" />
      </h2>
      {action}
    </div>
  );
}

export function SfButtonLink({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "outline"; className?: string }) {
  return (
    <Link
      href={href}
      className={cx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-sf px-5 text-sm font-medium tracking-wide transition-colors motion-reduce:transition-none",
        variant === "primary"
          ? "on-primary bg-sf-primary text-sf-on-primary hover:opacity-90"
          : "border border-sf-primary text-sf-primary hover:bg-sf-surface",
        className,
      )}
    >
      {children}
    </Link>
  );
}

/** Renders a content page body as React elements. Text only: React escapes everything. */
export function PageBody({ body }: { body: string }) {
  const blocks = parsePageBody(body);
  return (
    <div className="flex flex-col gap-4 text-base leading-relaxed text-sf-text">
      {blocks.map((b, i) => {
        if (b.type === "h2") return <h2 key={i} className="mt-4 font-sf-display text-2xl text-sf-text">{b.text}</h2>;
        if (b.type === "h3") return <h3 key={i} className="mt-2 font-sf-display text-xl text-sf-text">{b.text}</h3>;
        if (b.type === "ul")
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {b.items.map((it, j) => (
                <li key={j}>{it}</li>
              ))}
            </ul>
          );
        return <p key={i} className="break-words">{b.text}</p>;
      })}
    </div>
  );
}
