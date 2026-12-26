import Link from "@/components/link";
import type { CSSProperties, ReactNode } from "react";
import { Icon } from "@/components/icons";
import { themeStyleVars } from "@/lib/storefront-themes";
import { designStyleVars } from "@/lib/design/registry";
import type { DesignPack, HomeConfig } from "@/lib/design/types";
import type { PublicPageLink, PublicThemeConfig } from "@/server/modules/storefront";
import { Squiggle, monogram, type SfContext } from "./parts";
import { ProductArt } from "./product-art";

/**
 * Public storefront chrome: announcement bar, header, footer. Reused by the preview route and, later,
 * by cart and checkout pages. `headerActions` is the slot for the cart button (nothing is rendered until it exists).
 */
export function StorefrontShell({
  ctx,
  theme,
  pages,
  hasBlog,
  design,
  banner,
  headerActions,
  bottomBar,
  cartBar,
  calm,
  children,
}: {
  ctx: SfContext;
  theme: Pick<PublicThemeConfig, "preset" | "announcement">;
  pages: PublicPageLink[];
  /** Show a Blog link (only when there is something to read). */
  hasBlog?: boolean;
  /** When a homepage design is in effect its pack tokens (colours, type, radius) style the whole store. */
  design?: { pack: DesignPack; config: HomeConfig };
  banner?: ReactNode;
  headerActions?: ReactNode;
  /** Phone bottom navigation (buyer side). Fixed to the viewport; the spacer below keeps the footer readable above it. */
  bottomBar?: ReactNode;
  /** Sticky cart summary on browsing pages. */
  cartBar?: ReactNode;
  /** Pages with their own search or with one job to do (listing, cart, checkout): no search row on phones. */
  calm?: boolean;
  children: ReactNode;
}) {
  const vars = design ? designStyleVars(design.pack, design.config.paletteId) : themeStyleVars(theme.preset);
  // Serif faces carry headings at a medium weight, sans faces need the bold one.
  const serif = !/^(ui-)?sans|system-ui/.test(vars["--sf-display"] ?? "");
  const style = { ...vars, "--sf-dw": serif ? 500 : 750 } as CSSProperties;
  const footer = design?.config.footerVariant ?? "columns";
  const link = "inline-flex min-h-11 items-center rounded-full px-2 sm:px-3 text-sm font-semibold text-sf-text transition-colors hover:bg-sf-surface";
  return (
    <div className="sf-root flex min-h-dvh flex-col bg-sf-bg font-sf-body text-sf-text [&_.font-sf-display]:tracking-tight [&_.font-sf-display]:[font-weight:var(--sf-dw)]" style={style} data-testid="storefront" data-theme-preset={theme.preset} data-design-pack={design?.pack.id} data-footer={footer}>
      {banner}
      {theme.announcement && (
        <div className="relative bg-sf-ann-bg px-4 py-2 text-center text-xs font-medium tracking-wide text-sf-ann-text sm:text-sm" data-testid="announcement">
          <span className="inline-block max-w-full animate-rise-in [overflow-wrap:anywhere]">{theme.announcement}</span>
        </div>
      )}
      <header className="sticky top-0 z-30 border-b border-sf-border bg-[color-mix(in_oklab,var(--sf-bg)_88%,transparent)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 px-4 py-2 sm:px-6">
          <Link href={ctx.href("/")} className="group flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-sf font-sf-display text-lg text-sf-text sm:text-xl" data-testid="store-brand">
            <span aria-hidden="true" className="relative size-10 shrink-0 overflow-hidden rounded-[38%] transition-transform duration-300 ease-spring group-hover:-rotate-6 group-active:scale-90">
              <ProductArt name={ctx.storeName} className="absolute inset-0 h-full w-full" />
              <span className="absolute inset-0 m-auto flex size-7 items-center justify-center rounded-full bg-sf-bg text-xs font-bold leading-none before:content-[attr(data-m)]" data-m={monogram(ctx.storeName)} />
            </span>
            <span className="truncate">{ctx.storeName}</span>
          </Link>
          <nav aria-label="Store" className="flex md:order-2 items-center gap-0.5 sm:gap-1">
            <Link href={ctx.href("/shop")} className={link}>
              Shop
            </Link>
            {hasBlog && (
              <Link href={ctx.href("/blog")} className={link} data-testid="nav-blog">
                Blog
              </Link>
            )}
            {headerActions}
          </nav>
          <form action={ctx.href("/shop")} method="get" role="search" className={`${calm ? "hidden md:block" : "mt-1.5 w-full pb-1 md:mt-0 md:pb-0"} md:order-1 md:w-64 lg:w-80`}>
            <label htmlFor="sf-search" className="sr-only">Search products</label>
            <div className="group/s relative">
              <Icon name="search" size="sm" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sf-primary transition-transform duration-300 ease-spring group-focus-within/s:-rotate-12 group-focus-within/s:scale-125" />
              <input
                id="sf-search"
                name="q"
                type="search"
                enterKeyHint="search"
                maxLength={80}
                placeholder="Search products"
                className="h-11 w-full rounded-full border border-transparent bg-sf-surface pl-10 pr-4 text-base text-sf-text placeholder:text-sf-muted hover:border-sf-border md:text-sm"
              />
            </div>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-12 pt-4 sm:px-6 sm:pb-16 sm:pt-8">{children}</main>
      <Awning />
      <footer className="bg-sf-surface" data-testid="storefront-footer" data-variant={footer}>
        {footer === "compact" ? (
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-xs text-sf-muted">&copy; {new Date().getFullYear()} {ctx.storeName}. Powered by DigiTechzo Commerce</p>
            <FooterLinks ctx={ctx} pages={pages} className="sm:justify-end" />
          </div>
        ) : footer === "centered" ? (
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-3 px-4 py-10 text-center sm:px-6">
            <p className="font-sf-display text-2xl text-sf-text">{ctx.storeName}</p>
            <Squiggle />
            <FooterLinks ctx={ctx} pages={pages} className="justify-center" />
            <p className="text-xs text-sf-muted">&copy; {new Date().getFullYear()} {ctx.storeName}</p>
            <p className="text-xs text-sf-muted">Powered by DigiTechzo Commerce</p>
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 sm:grid-cols-2 sm:px-6">
            <div>
              <p className="font-sf-display text-2xl text-sf-text">{ctx.storeName}</p>
              <Squiggle className="mt-1" />
              <p className="mt-3 text-xs text-sf-muted">&copy; {new Date().getFullYear()} {ctx.storeName}</p>
            </div>
            <FooterLinks ctx={ctx} pages={pages} className="sm:justify-end" />
            <p className="text-xs text-sf-muted sm:col-span-2">Powered by DigiTechzo Commerce</p>
          </div>
        )}
      </footer>
      {cartBar}
      {bottomBar && (
        <>
          <div className="h-[calc(4rem+env(safe-area-inset-bottom))] bg-sf-surface md:hidden" aria-hidden="true" />
          {bottomBar}
        </>
      )}
    </div>
  );
}

/** Striped shop awning that closes every page. Pure CSS, theme colours. */
function Awning() {
  const stripe = "repeating-linear-gradient(90deg, var(--sf-primary) 0 24px, color-mix(in oklab, var(--sf-accent) 55%, var(--sf-bg)) 24px 48px)";
  const scallops = "radial-gradient(circle at 12px 0, #000 11.5px, transparent 12px) 0 14px / 24px 12px repeat-x, linear-gradient(#000 0 0) 0 0 / 100% 14px no-repeat";
  return (
    <div aria-hidden="true" className="bg-sf-surface">
      <div className="h-[26px]" style={{ background: stripe, mask: scallops, WebkitMask: scallops }} />
    </div>
  );
}

function FooterLinks({ ctx, pages, className }: { ctx: SfContext; pages: PublicPageLink[]; className?: string }) {
  if (pages.length === 0) return null;
  return (
    <nav aria-label="Store information">
      <ul className={`flex flex-wrap gap-x-5 gap-y-1 ${className ?? ""}`}>
        {pages.map((p) => (
          <li key={p.slug}>
            <Link href={ctx.href(`/pages/${p.slug}`)} className="inline-flex min-h-11 items-center text-sm text-sf-text hover:underline sm:min-h-8">
              {p.title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
