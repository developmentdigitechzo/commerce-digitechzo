import "server-only";
import Link from "@/components/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import type { Metadata } from "next";
import { Icon } from "@/components/icons";
import { firstParagraph } from "@/lib/page-body";
import { formatMinor } from "@/lib/money";
import type { Store } from "@/server/db/schema";
import { loadCanonicalBase, loadPublicRedirect, loadPublicSeo, loadStorefrontView, type SearchParams, type ViewData } from "./load";
import type { PublicSeo, PublicSeoRef } from "@/server/modules/seo";
import { makeHref, type SfContext } from "./parts";
import { StorefrontShell } from "./shell";
import { CartView } from "./commerce/cart-view";
import { CheckoutView } from "./commerce/checkout-view";
import { OrderView } from "./commerce/order-view";
import { onlinePaymentProviderId } from "@/server/payments";
import { toLocationPath } from "@/lib/redirect-rules";
import { DesignedHome } from "./home";
import { storefrontChrome } from "./account/chrome";
import { ProductExtras } from "./account/product-extras";
import { getBuyer } from "@/server/auth/buyer-session";
import { getDb } from "@/server/db/client";
import { listBuyerAddresses } from "@/server/modules/buyer-account";
import { BlogListView, BlogPostView, articleJsonLd } from "./blog-views";
import { blogPlainText } from "@/lib/blog-body";
import { ClosedView, ContentPageView, HomeView, ProductView, ShopView, jsonLdString, productJsonLd } from "./views";

export interface StorefrontTarget {
  store: Store;
  /** "" in host mode, `/s/<slug>` in path mode, `/app/stores/<id>/preview` in preview. */
  basePath: string;
  /** Authenticated preview: renders drafts, is never indexed and has no canonical URL. */
  preview: boolean;
}

function sfContext(t: StorefrontTarget): SfContext {
  return { storeName: t.store.name, slug: t.store.slug ?? "", currency: t.store.currency ?? "", basePath: t.basePath, href: makeHref(t.basePath), preview: t.preview };
}

const isOpen = (t: StorefrontTarget) => t.preview || t.store.status === "active";

function seoRefOf(view: ViewData): PublicSeoRef | null {
  switch (view.kind) {
    case "home":
      return { kind: "home" };
    case "product":
      return { kind: "product", slug: view.product.slug };
    case "page":
      return { kind: "page", slug: view.page.slug };
    case "shop":
      return view.category && view.categories.some((c) => c.slug === view.category) ? { kind: "category", slug: view.category } : null;
    default:
      return null;
  }
}

interface MetaDraft {
  title: string;
  description: string;
  /** Canonical path on the store (with query where relevant). */
  path: string;
  robots?: { index: boolean; follow: boolean };
}

/** Merchant SEO fields win; otherwise the safe fallbacks built from real store data are kept. */
function toMetadata(draft: MetaDraft, seo: PublicSeo | null, base: string | null, storeName: string): Metadata {
  const title = seo?.metaTitle || draft.title;
  const description = seo?.metaDescription || draft.description;
  const canonical = seo?.canonicalUrl || (base ? `${base}${draft.path}` : null);
  const robots = seo?.robots === "noindex" ? { index: false, follow: true } : draft.robots;
  const ogTitle = seo?.ogTitle || title;
  const ogDescription = seo?.ogDescription || description;
  const images = seo?.ogImageUrl ? [{ url: seo.ogImageUrl }] : undefined;
  return {
    title: { absolute: title },
    description,
    alternates: canonical ? { canonical } : undefined,
    robots,
    openGraph: { type: "website", siteName: storeName, title: ogTitle, description: ogDescription, ...(canonical ? { url: canonical } : {}), ...(images ? { images } : {}) },
    twitter: { card: images ? "summary_large_image" : "summary", title: ogTitle, description: ogDescription, ...(images ? { images: images.map((i) => i.url) } : {}) },
  };
}

export async function storefrontMetadata(t: StorefrontTarget, segments: string[], sp: SearchParams): Promise<Metadata> {
  // Draft / paused stores and previews are never indexed, and reveal nothing about the store.
  if (!isOpen(t)) return { title: "Store not open yet", robots: { index: false, follow: false } };
  const loaded = await loadStorefrontView(t.store, segments, sp, { preview: t.preview });
  if (!loaded) return { title: "Page not found", robots: { index: false, follow: false } };
  const { view, theme } = loaded;
  const name = t.store.name;
  if (view.kind === "cart" || view.kind === "checkout" || view.kind === "order") {
    // Personal and transactional pages: never indexed.
    const title = view.kind === "cart" ? "Your cart" : view.kind === "checkout" ? "Checkout" : "Your order";
    // The order link carries a private token: it must never leak through the Referer header either.
    return { title: { absolute: `${title} · ${name}` }, robots: { index: false, follow: false }, referrer: "no-referrer" };
  }
  const base = t.preview ? null : await loadCanonicalBase(t.store);
  const previewRobots = t.preview ? { index: false, follow: false } : undefined;
  const ref = t.preview ? null : seoRefOf(view);
  const seo = ref ? await loadPublicSeo(t.store, ref) : null;
  const fallbackDesc = theme.tagline || `Shop ${name}.`;
  const build = (draft: MetaDraft) => toMetadata(draft, seo, base, name);
  if (view.kind === "post") {
    const post = view.post;
    const plain = blogPlainText(post.body);
    const desc = post.seoDescription || post.excerpt || (Array.from(plain).length > 160 ? `${Array.from(plain).slice(0, 159).join("").trimEnd()}…` : plain);
    const title = post.seoTitle || `${post.title} · ${name}`;
    const canonical = base ? `${base}/blog/${post.slug}` : null;
    const image = post.cover ? [{ url: post.cover.src }] : undefined;
    return {
      title: { absolute: title },
      description: desc || `${post.title} on the ${name} blog.`,
      alternates: canonical ? { canonical } : undefined,
      robots: previewRobots,
      openGraph: { type: "article", siteName: name, title: post.seoTitle || post.title, description: desc || undefined, publishedTime: post.publishedAt.toISOString(), ...(canonical ? { url: canonical } : {}), ...(image ? { images: image } : {}) },
      twitter: { card: image ? "summary_large_image" : "summary", title: post.seoTitle || post.title, description: desc || undefined, ...(image ? { images: [post.cover!.src] } : {}) },
    };
  }
  switch (view.kind) {
    case "home":
      return build({ title: theme.tagline ? `${name} · ${theme.tagline}` : name, description: fallbackDesc, path: "", robots: previewRobots });
    case "shop": {
      const cat = view.categories.find((c) => c.slug === view.category);
      const qs = view.category ? `?category=${encodeURIComponent(view.category)}` : "";
      return build({
        title: `${cat ? cat.name : "Shop"} · ${name}`,
        description: `Browse ${cat ? cat.name.toLowerCase() : "all products"} at ${name}.`,
        path: `/shop${qs}`,
        // Internal search results are thin, near-infinite pages: keep them out of the index.
        robots: t.preview || view.q || view.minPrice || view.maxPrice || view.result.page > 1 ? { index: false, follow: true } : undefined,
      });
    }
    case "product": {
      const p = view.product;
      return build({
        title: `${p.name} · ${name}`,
        description: firstParagraph(p.description, 160) || `${p.name} from ${name}, ${formatMinor(p.priceMinor, p.currency)}.`,
        path: `/products/${p.slug}`,
        robots: previewRobots,
      });
    }
    case "blog":
      return build({ title: `Blog · ${name}`, description: `News and articles from ${name}.`, path: "/blog", robots: t.preview || view.page > 1 ? { index: false, follow: true } : undefined });
    case "page":
      return build({
        title: `${view.page.title} · ${name}`,
        description: firstParagraph(view.page.body, 160) || `${view.page.title} at ${name}.`,
        path: `/pages/${view.page.slug}`,
        robots: previewRobots,
      });
  }
}

export async function StorefrontRoute({ target, segments, sp }: { target: StorefrontTarget; segments: string[]; sp: SearchParams }) {
  if (!isOpen(target)) return <ClosedView />;
  const loaded = await loadStorefrontView(target.store, segments, sp, { preview: target.preview });
  if (!loaded) {
    if (!target.preview) {
      // Merchant redirects apply to unknown paths only, so they can never hide a live page.
      const hit = await loadPublicRedirect(target.store, `/${segments.join("/")}`);
      if (hit) (hit.status === 301 ? permanentRedirect : redirect)(`${target.basePath}${toLocationPath(hit.toPath)}`);
    }
    notFound();
  }
  const ctx: SfContext = { ...sfContext(target), quick: loaded.quick };
  const { view, theme, pages, design, hasBlog } = loaded;
  const { href: _href, quick: _quick, ...clientCtx } = ctx;
  void _href;
  void _quick;
  const banner = target.preview ? (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-amber-100 px-4 py-2 text-xs text-amber-950" data-testid="preview-banner">
      <span>
        <strong>Preview.</strong> Only signed-in members of your workspace can see this page
        {target.store.status !== "active" ? ". Your store is not published yet, so shoppers still see “not open yet”." : "."}
      </span>
      <Link href={`/app/stores/${target.store.id}/storefront`} target="_top" className="inline-flex min-h-11 items-center gap-1 font-medium sm:min-h-8 underline">
        <Icon name="prev" size="sm" /> Back to storefront settings
      </Link>
    </div>
  ) : undefined;

  const canonicalBaseUrl = target.preview ? null : await loadCanonicalBase(target.store);
  const jsonLd =
    view.kind === "product" && !target.preview
      ? productJsonLd({
          url: canonicalBaseUrl ? `${canonicalBaseUrl}/products/${view.product.slug}` : null,
          view,
          description: firstParagraph(view.product.description, 300),
        })
      : view.kind === "post" && !target.preview
        ? articleJsonLd({ url: canonicalBaseUrl ? `${canonicalBaseUrl}/blog/${view.post.slug}` : null, storeName: target.store.name, post: view.post, description: view.post.seoDescription || view.post.excerpt })
        : null;

  const chrome = target.preview ? null : storefrontChrome(ctx);
  // Signed-in shoppers get their saved contact details and addresses offered at checkout. Prices and stock
  // never come from here: the server prices the order again when it is placed.
  const buyer = !target.preview && (view.kind === "checkout" || view.kind === "order") ? await getBuyer(target.store) : null;
  const prefill =
    buyer && view.kind === "checkout"
      ? {
          name: buyer.name,
          email: buyer.email,
          phone: buyer.phone ?? "",
          addresses: (await listBuyerAddresses(await getDb(), buyer)).map((a) => ({
            id: a.id,
            recipientName: a.recipientName,
            line1: a.line1,
            line2: a.line2 ?? "",
            city: a.city,
            state: a.state ?? "",
            postalCode: a.postalCode,
            country: a.country,
            isDefault: a.isDefault,
          })),
        }
      : undefined;

  return (
    <StorefrontShell
      ctx={ctx}
      theme={theme}
      pages={pages}
      hasBlog={hasBlog}
      design={design ? { pack: design.pack, config: design.config } : undefined}
      banner={banner}
      headerActions={chrome?.headerActions}
      // Checkout is one task: no tabs, the "Place order" bar takes the bottom of the screen.
      bottomBar={view.kind === "checkout" ? undefined : chrome?.bottomBar}
      cartBar={view.kind === "home" || view.kind === "shop" || view.kind === "blog" || view.kind === "post" ? chrome?.cartBar : undefined}
      calm={view.kind === "shop" || view.kind === "product" || view.kind === "cart" || view.kind === "checkout" || view.kind === "order"}
    >
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />}
      {view.kind === "home" && (design?.data ? <DesignedHome ctx={ctx} pack={design.pack} config={design.config} data={design.data} storeName={target.store.name} /> : <HomeView ctx={ctx} theme={theme} view={view} />)}
      {view.kind === "shop" && <ShopView ctx={ctx} view={view} />}
      {view.kind === "product" && <ProductView ctx={ctx} view={view} />}
      {view.kind === "product" && !target.preview && <ProductExtras ctx={ctx} store={target.store} productSlug={view.product.slug} timezone={target.store.timezone} />}
      {view.kind === "page" && <ContentPageView view={view} />}
      {view.kind === "blog" && <BlogListView ctx={ctx} items={view.items} page={view.page} totalPages={view.totalPages} />}
      {view.kind === "post" && <BlogPostView ctx={ctx} post={view.post} draft={view.post.isDraft} />}
      {(view.kind === "cart" || view.kind === "checkout" || view.kind === "order") && target.preview && (
        <section className="mx-auto max-w-xl py-8 text-center" data-testid="preview-no-orders">
          <h1 className="font-sf-display text-3xl text-sf-text">Not available in preview</h1>
          <p className="mt-2 text-sf-muted">Cart, checkout and order pages work on the published store only.</p>
        </section>
      )}
      {!target.preview && view.kind === "cart" && <CartView ctx={clientCtx} />}
      {!target.preview && view.kind === "checkout" && <CheckoutView ctx={clientCtx} defaultCountry={target.store.country ?? "IN"} onlineIsTest={onlinePaymentProviderId() === "fake"} prefill={prefill} />}
      {!target.preview && view.kind === "order" && <OrderView ctx={clientCtx} orderNumber={view.orderNumber} token={view.token} signedIn={Boolean(buyer)} timezone={target.store.timezone} />}
    </StorefrontShell>
  );
}
