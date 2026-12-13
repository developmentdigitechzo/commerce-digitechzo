import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContentPageView, HomeView, ProductView, ShopView, productJsonLd } from "@/components/storefront/views";
import { makeHref, type SfContext } from "@/components/storefront/parts";
import { defaultThemeConfig, type PublicProduct, type PublicProductCard } from "@/server/modules/storefront";

const ctx = (basePath = "/s/acme"): SfContext => ({ storeName: "Acme <b>", slug: "acme", currency: "INR", basePath, href: makeHref(basePath) });
const card = (name: string, over: Partial<PublicProductCard> = {}): PublicProductCard => ({
  slug: "p", name, category: null, currency: "INR", priceMinor: 49900, hasPriceRange: false, availability: "in_stock", stockLabel: "In stock", ...over,
});
const product = (over: Partial<PublicProduct> = {}): PublicProduct => ({
  slug: "scarf", name: "Scarf", description: "Soft.\n\nWarm.", category: null, currency: "INR", priceMinor: 49900, maxPriceMinor: 49900,
  availability: "in_stock", stockLabel: "In stock",
  variants: [{ id: "11111111-1111-4111-8111-111111111111", title: "Red", options: { Color: "Red" }, priceMinor: 49900, availability: "in_stock", stockLabel: "In stock" }],
  ...over,
});

describe("storefront rendering (static markup)", () => {
  it("escapes merchant-supplied text everywhere (no HTML injection)", () => {
    const evil = '<img src=x onerror=alert(1)>';
    const home = renderToStaticMarkup(
      createElement(HomeView, { ctx: ctx(), theme: { ...defaultThemeConfig(), tagline: evil }, view: { kind: "home", categories: [], latest: [card(evil)], aboutTeaser: evil } }),
    );
    expect(home).not.toContain("<img");
    expect(home).toContain("&lt;img");
    const page = renderToStaticMarkup(createElement(ContentPageView, { view: { kind: "page", page: { slug: "a", title: evil, body: `# ${evil}\n\n- ${evil}\n\n${evil}` } } }));
    expect(page).not.toContain("<img");
  });

  it("links follow the base path (path mode, host mode and preview)", () => {
    const view = { kind: "home" as const, categories: [], latest: [card("Scarf", { slug: "scarf" })], aboutTeaser: "" };
    expect(renderToStaticMarkup(createElement(HomeView, { ctx: ctx("/s/acme"), theme: defaultThemeConfig(), view }))).toContain('href="/s/acme/products/scarf"');
    expect(renderToStaticMarkup(createElement(HomeView, { ctx: ctx(""), theme: defaultThemeConfig(), view }))).toContain('href="/products/scarf"');
    expect(makeHref("")("/")).toBe("/");
    expect(makeHref("/s/acme")("/")).toBe("/s/acme");
  });

  it("product page is truthful: no purchase button, honest buy area, stock label", () => {
    const html = renderToStaticMarkup(createElement(ProductView, { ctx: ctx(), view: { kind: "product", product: product(), variantId: product().variants[0]!.id } }));
    expect(html).toContain("Checkout coming soon");
    expect(html).not.toMatch(/<button/i);
    expect(html).toContain("In stock");
    expect(html).toContain("₹499.00");
  });

  it("empty store and empty search states render without products", () => {
    const home = renderToStaticMarkup(createElement(HomeView, { ctx: ctx(), theme: defaultThemeConfig(), view: { kind: "home", categories: [], latest: [], aboutTeaser: "" } }));
    expect(home).toContain("Products are on their way");
    const shop = renderToStaticMarkup(
      createElement(ShopView, { ctx: ctx(), view: { kind: "shop", result: { items: [], total: 0, page: 1, pageSize: 24, totalPages: 1 }, categories: [], q: "zzz", category: "", sort: "newest" } }),
    );
    expect(shop).toContain("No products match");
  });

  it("JSON-LD only contains real price and availability", () => {
    const ld = productJsonLd({ url: null, view: { kind: "product", product: product({ availability: "sold_out" }), variantId: "x" }, description: "" });
    expect(ld).toMatchObject({ "@type": "Product", offers: { "@type": "Offer", price: "499.00", priceCurrency: "INR", availability: "https://schema.org/OutOfStock" } });
    expect(JSON.stringify(ld)).not.toMatch(/image|aggregateRating|review/i);
    const range = productJsonLd({ url: null, view: { kind: "product", product: product({ maxPriceMinor: 99900 }), variantId: "x" }, description: "" });
    expect(range).toMatchObject({ offers: { "@type": "AggregateOffer", lowPrice: "499.00", highPrice: "999.00" } });
  });
});
