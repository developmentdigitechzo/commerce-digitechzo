import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Icon } from "@/components/icons";
import { themeStyleVars } from "@/lib/storefront-themes";
import { designStyleVars } from "@/lib/design/registry";
import type { DesignPack, HomeConfig } from "@/lib/design/types";
import type { PublicPageLink, PublicThemeConfig } from "@/server/modules/storefront";
import type { SfContext } from "./parts";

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
  children: ReactNode;
}) {
  const style = (design ? designStyleVars(design.pack, design.config.paletteId) : themeStyleVars(theme.preset)) as CSSProperties;
  const footer = design?.config.footerVariant ?? "columns";
  return (
    <div className="sf-root flex min-h-dvh flex-col bg-sf-bg font-sf-body text-sf-text" style={style} data-testid="storefront" data-theme-preset={theme.preset} data-design-pack={design?.pack.id} data-footer={footer}>
      {banner}
      {theme.announcement && (
        <div className="bg-sf-ann-bg px-4 py-2 text-center text-xs tracking-wide text-sf-ann-text sm:text-sm" data-testid="announcement">
          {theme.announcement}
        </div>
      )}
      <header className="border-b border-sf-border">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Link href={ctx.href("/")} className="min-w-0 truncate rounded-sf font-sf-display text-xl tracking-wide text-sf-text sm:text-2xl" data-testid="store-brand">
            {ctx.storeName}
          </Link>
          <nav aria-label="Store" className="ml-auto flex items-center gap-1 sm:gap-2">
            <Link href={ctx.href("/shop")} className="inline-flex min-h-11 items-center rounded-sf px-3 text-sm font-medium text-sf-text hover:underline">
              Shop
            </Link>
            {hasBlog && (
              <Link href={ctx.href("/blog")} className="inline-flex min-h-11 items-center rounded-sf px-3 text-sm font-medium text-sf-text hover:underline" data-testid="nav-blog">
                Blog
              </Link>
            )}
            <form action={ctx.href("/shop")} method="get" role="search" className="hidden md:block">
              <label htmlFor="sf-search" className="sr-only">Search products</label>
              <div className="relative">
                <Icon name="search" size="sm" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sf-muted" />
                <input
                  id="sf-search"
                  name="q"
                  type="search"
                  maxLength={80}
                  placeholder="Search products"
                  className="h-10 w-56 rounded-sf border border-sf-border bg-sf-bg pl-9 pr-3 text-sm text-sf-text placeholder:text-sf-muted"
                />
              </div>
            </form>
            <Link href={ctx.href("/shop")} aria-label="Search products" className="inline-flex h-11 w-11 items-center justify-center rounded-sf text-sf-text hover:bg-sf-surface md:hidden">
              <Icon name="search" size="md" />
            </Link>
            {headerActions}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>
      <footer className="border-t border-sf-border bg-sf-surface" data-testid="storefront-footer" data-variant={footer}>
        {footer === "compact" ? (
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-xs text-sf-muted">&copy; {new Date().getFullYear()} {ctx.storeName}. Powered by DigiTechzo Commerce</p>
            <FooterLinks ctx={ctx} pages={pages} className="sm:justify-end" />
          </div>
        ) : footer === "centered" ? (
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-3 px-4 py-10 text-center sm:px-6">
            <p className="font-sf-display text-xl text-sf-text">{ctx.storeName}</p>
            <FooterLinks ctx={ctx} pages={pages} className="justify-center" />
            <p className="text-xs text-sf-muted">&copy; {new Date().getFullYear()} {ctx.storeName}</p>
            <p className="text-xs text-sf-muted">Powered by DigiTechzo Commerce</p>
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 sm:grid-cols-2 sm:px-6">
            <div>
              <p className="font-sf-display text-lg text-sf-text">{ctx.storeName}</p>
              <p className="mt-1 text-xs text-sf-muted">&copy; {new Date().getFullYear()} {ctx.storeName}</p>
            </div>
            <FooterLinks ctx={ctx} pages={pages} className="sm:justify-end" />
            <p className="text-xs text-sf-muted sm:col-span-2">Powered by DigiTechzo Commerce</p>
          </div>
        )}
      </footer>
      {bottomBar && (
        <>
          <div className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden" aria-hidden="true" />
          {bottomBar}
        </>
      )}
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
