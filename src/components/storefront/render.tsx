import "server-only";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Icon } from "@/components/icons";
import { getAppUrl } from "@/lib/app-url";
import { firstParagraph } from "@/lib/page-body";
import { storeOrigin } from "@/lib/storefront-routing";
import { formatMinor } from "@/lib/money";
import type { Store } from "@/server/db/schema";
import { loadStorefrontView, type SearchParams } from "./load";
import { makeHref, type SfContext } from "./parts";
import { StorefrontShell } from "./shell";
import { CartLink } from "./commerce/cart-link";
import { CartView } from "./commerce/cart-view";
import { CheckoutView } from "./commerce/checkout-view";
import { OrderView } from "./commerce/order-view";
import { onlinePaymentProviderId } from "@/server/payments";
import { ClosedView, ContentPageView, HomeView, ProductView, ShopView, jsonLdString, productJsonLd } from "./views";

export interface StorefrontTarget {
  store: Store;
  /** "" in host mode, `/s/<slug>` in path mode, `/app/stores/<id>/preview` in preview. */
  basePath: string;
  /** Authenticated preview: renders drafts, is never indexed and has no canonical URL. */
  preview: boolean;
}

function canonicalBase(slug: string): string | null {
  const origin = storeOrigin(slug, process.env.STORE_ROOT_DOMAIN ?? "");
  if (origin) return origin;
  const app = getAppUrl();
  return app ? `${app}/s/${slug}` : null;
}

function sfContext(t: StorefrontTarget): SfContext {
  return { storeName: t.store.name, slug: t.store.slug ?? "", currency: t.store.currency ?? "", basePath: t.basePath, href: makeHref(t.basePath), preview: t.preview };
}

const isOpen = (t: StorefrontTarget) => t.preview || t.store.status === "active";

export async function storefrontMetadata(t: StorefrontTarget, segments: string[], sp: SearchParams): Promise<Metadata> {
  // Draft / paused stores and previews are never indexed, and reveal nothing about the store.
  if (!isOpen(t)) return { title: "Store not open yet", robots: { index: false, follow: false } };
  const loaded = await loadStorefrontView(t.store, segments, sp);
  if (!loaded) return { title: "Page not found", robots: { index: false, follow: false } };
  const { view, theme } = loaded;
  const name = t.store.name;
  const base = t.preview ? null : canonicalBase(t.store.slug ?? "");
  const canon = (path: string) => (base ? { canonical: `${base}${path}` } : undefined);
  const robots = t.preview ? { index: false, follow: false } : undefined;
  const fallbackDesc = theme.tagline || `Shop ${name}.`;
  switch (view.kind) {
    case "home":
      return { title: { absolute: theme.tagline ? `${name} · ${theme.tagline}` : name }, description: fallbackDesc, alternates: canon(""), robots };
    case "shop": {
      const cat = view.categories.find((c) => c.slug === view.category);
      const qs = view.category ? `?category=${encodeURIComponent(view.category)}` : "";
      return {
        title: { absolute: `${cat ? cat.name : "Shop"} · ${name}` },
        description: `Browse ${cat ? cat.name.toLowerCase() : "all products"} at ${name}.`,
        alternates: canon(`/shop${qs}`),
        // Internal search results are thin, near-infinite pages: keep them out of the index.
        robots: t.preview || view.q || view.result.page > 1 ? { index: false, follow: true } : undefined,
      };
    }
    case "product": {
      const p = view.product;
      return {
        title: { absolute: `${p.name} · ${name}` },
        description: firstParagraph(p.description, 160) || `${p.name} from ${name}, ${formatMinor(p.priceMinor, p.currency)}.`,
        alternates: canon(`/products/${p.slug}`),
        robots,
      };
    }
    case "cart":
    case "checkout":
    case "order": {
      const title = view.kind === "cart" ? "Your cart" : view.kind === "checkout" ? "Checkout" : "Your order";
      // Personal and transactional pages: never indexed.
      return { title: { absolute: `${title} · ${name}` }, robots: { index: false, follow: false } };
    }
    case "page":
      return {
        title: { absolute: `${view.page.title} · ${name}` },
        description: firstParagraph(view.page.body, 160) || `${view.page.title} at ${name}.`,
        alternates: canon(`/pages/${view.page.slug}`),
        robots,
      };
  }
}

export async function StorefrontRoute({ target, segments, sp }: { target: StorefrontTarget; segments: string[]; sp: SearchParams }) {
  if (!isOpen(target)) return <ClosedView />;
  const loaded = await loadStorefrontView(target.store, segments, sp);
  if (!loaded) notFound();
  const ctx = sfContext(target);
  const { view, theme, pages } = loaded;
  const { href: _href, ...clientCtx } = ctx;
  void _href;
  const banner = target.preview ? (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-amber-100 px-4 py-2 text-xs text-amber-950" data-testid="preview-banner">
      <span>
        <strong>Preview.</strong> Only signed-in members of your workspace can see this page
        {target.store.status !== "active" ? ". Your store is not published yet, so shoppers still see “not open yet”." : "."}
      </span>
      <Link href={`/app/stores/${target.store.id}/storefront`} className="inline-flex min-h-8 items-center gap-1 font-medium underline">
        <Icon name="prev" size="sm" /> Back to storefront settings
      </Link>
    </div>
  ) : undefined;

  const jsonLd =
    view.kind === "product" && !target.preview
      ? productJsonLd({
          url: canonicalBase(ctx.slug) ? `${canonicalBase(ctx.slug)}/products/${view.product.slug}` : null,
          view,
          description: firstParagraph(view.product.description, 300),
        })
      : null;

  return (
    <StorefrontShell
      ctx={ctx}
      theme={theme}
      pages={pages}
      banner={banner}
      headerActions={target.preview ? undefined : <CartLink slug={ctx.slug} href={ctx.href("/cart")} />}
    >
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />}
      {view.kind === "home" && <HomeView ctx={ctx} theme={theme} view={view} />}
      {view.kind === "shop" && <ShopView ctx={ctx} view={view} />}
      {view.kind === "product" && <ProductView ctx={ctx} view={view} />}
      {view.kind === "page" && <ContentPageView view={view} />}
      {(view.kind === "cart" || view.kind === "checkout" || view.kind === "order") && target.preview && (
        <section className="mx-auto max-w-xl py-8 text-center" data-testid="preview-no-orders">
          <h1 className="font-sf-display text-3xl text-sf-text">Not available in preview</h1>
          <p className="mt-2 text-sf-muted">Cart, checkout and order pages work on the published store only.</p>
        </section>
      )}
      {!target.preview && view.kind === "cart" && <CartView ctx={clientCtx} />}
      {!target.preview && view.kind === "checkout" && <CheckoutView ctx={clientCtx} defaultCountry={target.store.country ?? "IN"} onlineIsTest={onlinePaymentProviderId() === "fake"} />}
      {!target.preview && view.kind === "order" && <OrderView ctx={clientCtx} orderNumber={view.orderNumber} />}
    </StorefrontShell>
  );
}
