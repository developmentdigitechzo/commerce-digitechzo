import Link from "@/components/link";
import type { ReactNode } from "react";
import { formatMinor } from "@/lib/money";
import { parsePageBody } from "@/lib/page-body";
import type { Availability, PublicProductCard } from "@/server/modules/storefront";
import { Icon } from "@/components/icons";
import { WishlistToggle } from "./account/wishlist-toggle";
import { QuickAdd } from "./commerce/quick-add";
import { ProductArt } from "./product-art";
import { EmptyScene, type SceneKind } from "./scenes";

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
  /** Sellable options of the products on this page, by product slug. Absent when the store cannot take orders. */
  quick?: Record<string, QuickBuy>;
}

/** What a product card needs to offer "Add": its options with price and limited stock. `more` = too many, use the product page. */
export interface QuickBuy {
  options: { id: string; title: string; priceMinor: number; soldOut: boolean; left?: number }[];
  more: boolean;
}

/** The serializable part of SfContext: what a server component may pass to a client component. */
export type SfClientContext = Omit<SfContext, "href" | "quick">;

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

/** Picture for a product without a photo: generated cut-paper art plus its initials on a stamp. Never a fake photo. */
export function PlaceholderTile({ name, size = "card", caption, aspect, className }: { name: string; size?: "card" | "hero"; caption?: string; aspect?: string; className?: string }) {
  return (
    <div
      className={cx("relative w-full overflow-hidden rounded-sf", !aspect && (size === "hero" ? "aspect-square md:aspect-[4/5]" : "aspect-square"), className)}
      style={aspect ? { aspectRatio: aspect } : undefined}
      aria-hidden="true"
    >
      <ProductArt name={name} className="absolute inset-0 h-full w-full" />
      <Stamp name={name} className={size === "hero" ? "bottom-4 left-4 size-14 text-lg" : "bottom-2 left-2 size-8 text-[11px]"} />
      {caption && <span className="absolute right-3 top-3 rounded-full bg-sf-bg px-3 py-1 text-xs text-sf-muted">{caption}</span>}
    </div>
  );
}

/** Round stamp with initials, like a maker's mark. */
export function Stamp({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" className={cx("absolute inline-flex -rotate-6 items-center justify-center rounded-full border-2 border-sf-bg bg-sf-text font-bold leading-none tracking-tight text-sf-bg", className)}>
      {monogram(name)}
    </span>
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
export function SfImage({ image, size = "card", sizes, priority, aspect, className }: { image: SfImageData; size?: "card" | "hero" | "free"; sizes: string; priority?: boolean; aspect?: string; className?: string }) {
  /* eslint-disable-next-line @next/next/no-img-element -- renditions are pre-sized on upload; the optimizer is not used */
  const img = <img src={image.src} srcSet={image.srcSet} sizes={sizes} alt={image.alt} width={image.width} height={image.height} loading={priority ? "eager" : "lazy"} decoding="async" className={size === "free" ? "h-auto w-full rounded-sf" : "h-full w-full object-contain transition-transform duration-500 ease-standard group-hover:scale-105 motion-reduce:transform-none"} data-testid="product-image" />;
  if (size === "free") return img;
  return (
    <div className={cx("relative w-full overflow-hidden rounded-sf bg-sf-surface", !aspect && (size === "hero" ? "aspect-square md:aspect-[4/5]" : "aspect-square"), className)} style={aspect ? { aspectRatio: aspect } : undefined}>
      {img}
    </div>
  );
}

export function Price({ minor, currency, from, className }: { minor: number; currency: string; from?: boolean; className?: string }) {
  return (
    <span className={cx("tabular-nums", className)}>
      {from && <span className="mr-1 text-[0.8em] font-normal text-sf-muted">From</span>}
      {formatMinor(minor, currency)}
    </span>
  );
}

export function StockNote({ availability, label, className }: { availability: Availability; label: string; className?: string }) {
  const tone = availability === "sold_out" ? "text-sf-muted" : availability === "low_stock" ? "text-sf-accent-text" : "text-sf-muted";
  return <span className={cx("font-medium", className ?? "text-xs", tone)}>{label}</span>;
}

/**
 * Product tile shared by every listing. The name is the link and stretches over the whole card; the heart and the
 * Add button sit above it, so each stays a separate, reachable control.
 */
export function CardFrame({ product, ctx, aspect, badge, meta, className }: { product: PublicProductCard; ctx: SfContext; aspect?: string; badge?: ReactNode; meta?: ReactNode; className?: string }) {
  const soldOut = product.availability === "sold_out";
  const href = ctx.href(`/products/${product.slug}`);
  const quick = soldOut ? undefined : ctx.quick?.[product.slug];
  return (
    <li className={cx("group relative flex min-w-0 flex-col", className)} data-testid="product-card">
      {/* Press feedback scales the picture only: a transform on the wrapper would put the Add button under the card link while pressed. */}
      <div className="relative">
        <div className={cx("transition-transform duration-200 ease-spring group-active:scale-[.98] motion-reduce:transform-none", soldOut && "opacity-60 grayscale")}>
          {product.image ? <SfImage image={product.image} aspect={aspect} sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw" /> : <PlaceholderTile name={product.name} aspect={aspect} />}
        </div>
        {badge && <span className="absolute left-2 top-2">{badge}</span>}
        {quick && quick.options.length > 0 && (
          <div className="absolute -bottom-4 right-2 z-10">
            <QuickAdd slug={ctx.slug} name={product.name} quick={quick} currency={product.currency} productHref={href} />
          </div>
        )}
      </div>
      {!ctx.preview && <WishlistToggle slug={ctx.slug} productSlug={product.slug} productName={product.name} loginHref={ctx.href(`/account/login?next=${encodeURIComponent("/account/wishlist")}`)} />}
      <div className={cx("flex flex-col gap-0.5 px-0.5", ctx.quick ? "mt-6" : "mt-3")}>
        <span className="text-base font-bold leading-tight text-sf-text sm:text-lg">
          <Price minor={product.priceMinor} currency={product.currency} from={product.hasPriceRange} />
        </span>
        <Link
          href={href}
          className="break-words text-sm leading-snug text-sf-text outline-none after:absolute after:inset-0 after:rounded-sf after:content-[''] group-hover:underline focus-visible:after:outline-2 focus-visible:after:outline-offset-4 focus-visible:after:outline-sf-primary sm:text-base"
          aria-label={`${product.name}, ${formatMinor(product.priceMinor, product.currency)}, ${product.stockLabel}`}
        >
          {product.name}
        </Link>
        {meta}
        {product.availability !== "in_stock" && <StockNote availability={product.availability} label={product.stockLabel} />}
      </div>
    </li>
  );
}

export function ProductCard({ product, ctx }: { product: PublicProductCard; ctx: SfContext }) {
  return <CardFrame product={product} ctx={ctx} />;
}

export function ProductGrid({ items, ctx }: { items: PublicProductCard[]; ctx: SfContext }) {
  return (
    <ul className="stagger grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-5 sm:gap-y-9 md:grid-cols-3 lg:grid-cols-4" data-testid="product-grid">
      {items.map((p) => (
        <ProductCard key={p.slug} product={p} ctx={ctx} />
      ))}
    </ul>
  );
}

/** Hand-drawn underline that gives headings a little life. */
export function Squiggle({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 72 10" className={cx("h-2.5 w-[4.5rem] text-sf-accent", className)}>
      <path d="M2 6q8.5-7 17 0t17 0 17 0 17 0" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

/** Page title used by every inner page. */
export function PageTitle({ children, id, className }: { children: ReactNode; id?: string; className?: string }) {
  return (
    <div className={className}>
      <h1 id={id} className="break-words font-sf-display text-3xl leading-tight text-sf-text sm:text-[2.6rem]">{children}</h1>
      <Squiggle className="mt-1.5" />
    </div>
  );
}

export function SectionHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4 sm:mb-6">
      <h2 className="font-sf-display text-[1.4rem] leading-tight text-sf-text sm:text-3xl">
        {children}
        <Squiggle className="mt-1" />
      </h2>
      {action}
    </div>
  );
}

export const moreLinkClass = "group/more inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full pl-4 pr-3 text-sm font-semibold text-sf-primary transition-colors hover:bg-sf-surface";

/** "View all" link with an arrow that leans forward. */
export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={moreLinkClass}>
      {children} <Icon name="next" size="sm" className="transition-transform duration-200 ease-spring group-hover/more:translate-x-1" />
    </Link>
  );
}

/** Friendly empty or waiting state with one small scene. */
export function EmptyState({ scene, title, body, action, testId, as: Tag = "h2", titleTestId }: { scene: SceneKind; title: string; body?: ReactNode; action?: ReactNode; testId?: string; as?: "h1" | "h2" | "p"; titleTestId?: string }) {
  return (
    <section className="mx-auto flex max-w-lg flex-col items-center px-4 py-8 text-center sm:py-12" data-testid={testId}>
      <EmptyScene kind={scene} />
      <Tag className="mt-5 font-sf-display text-2xl text-sf-text sm:text-3xl" data-testid={titleTestId}>{title}</Tag>
      {body && <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-sf-muted sm:text-base">{body}</p>}
      {action && <div className="mt-6 flex justify-center">{action}</div>}
    </section>
  );
}

export const sfPrimary =
  "on-primary inline-flex min-h-12 items-center justify-center gap-2 rounded-sf bg-sf-primary px-6 text-sm font-semibold text-sf-on-primary transition-[transform,opacity] duration-200 ease-spring hover:opacity-90 active:scale-95 motion-reduce:transform-none";
export const sfOutline =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-sf border-2 border-sf-primary px-5 text-sm font-semibold text-sf-primary transition-[transform,background-color] duration-200 ease-spring hover:bg-sf-surface active:scale-95 motion-reduce:transform-none";

export function SfButtonLink({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "outline"; className?: string }) {
  return (
    <Link href={href} className={cx(variant === "primary" ? sfPrimary : sfOutline, className)}>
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
