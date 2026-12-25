import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/design/contrast";
import { composeHome, sectionVisibility } from "@/lib/design/compose";
import { validateHomeConfig } from "@/lib/design/config";
import { checkLink, internalTarget } from "@/lib/design/link";
import { getPack, listPacks, packProblems, suggestPack, validatePack } from "@/lib/design/registry";
import { SECTION_LIBRARY, UNAVAILABLE_SECTIONS } from "@/lib/design/sections";
import { SECTION_TYPES, type DataSummary, type DesignPack, type HomeConfig } from "@/lib/design/types";
import { DesignedHome } from "@/components/storefront/home";
import { makeHref, type SfContext } from "@/components/storefront/parts";
import type { HomeData } from "@/server/modules/home-data";
import type { PublicProductCard } from "@/server/modules/storefront";
import { can } from "@/server/tenancy/permissions";

const apparel = getPack("apparel-fashion")!;
const general = getPack("general-retail")!;
const NONE: DataSummary = { productCount: 0, categoryCount: 0, newArrivalCount: 0, bestSellerCount: 0, hasAbout: false, trustFactCount: 0, richCategorySlugs: [] };
const RICH: DataSummary = { productCount: 12, categoryCount: 4, newArrivalCount: 3, bestSellerCount: 0, hasAbout: false, trustFactCount: 0, richCategorySlugs: ["kurtas", "scarves"] };

describe("design packs are validated data", () => {
  it("built-in packs have no problems and Apparel offers at least 4 hero variants", () => {
    for (const p of listPacks()) expect(packProblems(p)).toEqual([]);
    expect(apparel.sections.find((s) => s.type === "hero")!.allowedVariants.length).toBeGreaterThanOrEqual(4);
  });

  it("Apparel is genuinely fashion-oriented and differs from the general pack in structure, not only colour", () => {
    expect(apparel.productCard.style).toBe("portrait_detail");
    expect(apparel.productCard.aspect).toBe("4 / 5");
    expect(apparel.radius).toBe("0px");
    expect(apparel.typography.labelUppercase).toBe(true);
    expect(apparel.typography.display).toMatch(/serif/);
    expect(general.productCard.style).toBe("plain");
    expect(general.radius).not.toBe(apparel.radius);
    expect(apparel.sections.map((s) => s.type)).not.toEqual(general.sections.map((s) => s.type));
    expect(apparel.sections.find((s) => s.type === "hero")!.defaultVariant).not.toBe(general.sections.find((s) => s.type === "hero")!.defaultVariant);
  });

  it("every palette text pair meets WCAG AA (4.5:1)", () => {
    for (const p of listPacks())
      for (const pal of p.palettes) {
        const t = pal.tokens;
        expect(contrastRatio(t.text, t.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.onPrimary, t.primary)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.muted, t.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.announcementText, t.announcementBg)).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("rejects packs with low contrast, unknown variants, bad colours and a missing hero", () => {
    const clone = (): DesignPack => structuredClone(apparel);
    const lowContrast = clone();
    lowContrast.palettes[0]!.tokens.muted = "#cccccc";
    expect(packProblems(lowContrast).join(" ")).toMatch(/muted on bg/);
    const badVariant = clone();
    badVariant.sections[1]!.allowedVariants.push("nope");
    expect(packProblems(badVariant).join(" ")).toMatch(/unknown variant nope/);
    const badHex = clone();
    badHex.palettes[0]!.tokens.bg = "white";
    expect(packProblems(badHex).join(" ")).toMatch(/not #rrggbb/);
    const noHero = clone();
    noHero.sections = noHero.sections.filter((s) => s.type !== "hero");
    expect(packProblems(noHero).join(" ")).toMatch(/hero section is required/);
    expect(() => validatePack(noHero)).toThrow();
  });

  it("section library: every section has real variants and homepage sections that are not built are listed with a truthful reason", () => {
    for (const t of SECTION_TYPES) expect(SECTION_LIBRARY[t].variants.length).toBeGreaterThanOrEqual(2);
    expect(SECTION_LIBRARY.hero.variants.length).toBeGreaterThanOrEqual(4);
    expect(UNAVAILABLE_SECTIONS.map((u) => u.id).sort()).toEqual(["editorial", "newsletter", "reviews"]);
    // The blog and reviews exist as features; only their homepage sections are missing.
    for (const u of UNAVAILABLE_SECTIONS) expect(u.reason, u.id).toMatch(/homepage .* not built yet/);
    expect(SECTION_TYPES as readonly string[]).not.toContain("reviews");
  });

  it("suggests a pack from the brand industry, and none when nothing matches", () => {
    expect(suggestPack("Women's clothing & fashion")?.id).toBe("apparel-fashion");
    expect(suggestPack("Industrial pumps")).toBeNull();
    expect(suggestPack(null)).toBeNull();
  });
});

describe("button destinations", () => {
  it("accepts internal paths and https only", () => {
    expect(checkLink("/shop")).toMatchObject({ ok: true, external: false });
    expect(checkLink("/shop?category=kurtas")).toMatchObject({ ok: true });
    expect(checkLink("https://example.com/sale")).toMatchObject({ ok: true, external: true });
  });
  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>1</script>",
    "http://example.com",
    "//evil.example.com",
    "/\\evil.example.com",
    "vbscript:x",
    "https://user:pw@example.com",
    "https://localhost",
    "/a b",
    "",
    "shop",
    "https://" + "a".repeat(400) + ".com",
  ])("rejects %j", (bad) => {
    expect(checkLink(bad).ok).toBe(false);
  });
  it("internal targets are an allowlist of real store routes", () => {
    expect(internalTarget("/")).toEqual({ kind: "home" });
    expect(internalTarget("/shop?category=kurtas")).toEqual({ kind: "shop", category: "kurtas" });
    expect(internalTarget("/products/silk-scarf")).toEqual({ kind: "product", slug: "silk-scarf" });
    expect(internalTarget("/pages/about")).toEqual({ kind: "page", slug: "about" });
    expect(internalTarget("/cart")).toEqual({ kind: "cart" });
    expect(internalTarget("/app/stores")).toBeNull();
    expect(internalTarget("/api/v1/events")).toBeNull();
    expect(internalTarget("/shop?q=x")).toBeNull();
  });
});

const baseConfig = (): HomeConfig => composeHome(apparel, RICH, { storeName: "Aurora" });
const withSection = (key: string, patch: Record<string, unknown>): HomeConfig => {
  const c = baseConfig();
  return { ...c, sections: c.sections.map((s) => (s.key === key ? ({ ...s, ...patch } as typeof s) : s)) };
};
const errorsOf = (c: unknown) => {
  const v = validateHomeConfig(c);
  return v.ok ? {} : v.errors;
};

describe("config validation", () => {
  it("accepts a composed config and normalises it", () => {
    expect(validateHomeConfig(baseConfig()).ok).toBe(true);
  });
  it("rejects a variant the pack does not allow, an unknown palette and unknown keys", () => {
    expect(Object.values(errorsOf(withSection("hero", { variant: "carousel" }))).join()).toMatch(/Choose a layout/);
    expect(errorsOf({ ...baseConfig(), paletteId: "neon" }).paletteId).toBeTruthy();
    expect(Object.keys(errorsOf({ ...baseConfig(), css: "x" })).length).toBeGreaterThan(0);
    const c = baseConfig();
    const bad = { ...c, sections: c.sections.map((s) => (s.key === "hero" ? { ...s, content: { ...s.content, style: "color:red" } } : s)) };
    expect(validateHomeConfig(bad).ok).toBe(false);
  });
  it("rejects HTML, control characters and over-long text", () => {
    const hero = (content: Record<string, unknown>) => errorsOf(withSection("hero", { content }));
    expect(Object.values(hero({ headline: "<script>alert(1)</script>" })).join()).toMatch(/Plain text/);
    expect(Object.values(hero({ headline: "a\u0000b" })).join()).toMatch(/control/);
    expect(Object.values(hero({ headline: "x".repeat(81) })).join()).toMatch(/at most 80/);
    expect(Object.values(hero({ body: "x".repeat(401) })).join()).toMatch(/at most 400/);
  });
  it("button text and destination come together, and the destination must be safe", () => {
    const at = (content: Record<string, unknown>) => errorsOf(withSection("hero", { content }))["sections.0.ctaHref"];
    expect(at({ ctaLabel: "Shop", ctaHref: "javascript:alert(1)" })).toBeTruthy();
    expect(at({ ctaLabel: "Shop", ctaHref: "http://example.com" })).toBeTruthy();
    expect(at({ ctaLabel: "Shop" })).toMatch(/where the button should go/);
    expect(at({ ctaLabel: "Shop", ctaHref: "/admin" })).toMatch(/Choose Home, Shop/);
    expect(errorsOf(withSection("hero", { content: { ctaHref: "/shop" } }))["sections.0.ctaLabel"]).toMatch(/button text/);
    expect(validateHomeConfig(withSection("hero", { content: { ctaLabel: "Shop", ctaHref: "/shop" } })).ok).toBe(true);
    expect(validateHomeConfig(withSection("hero", { content: { ctaLabel: "Sale", ctaHref: "https://example.com/sale" } })).ok).toBe(true);
  });
  it("only offers fields a section supports, and caps picks", () => {
    expect(Object.values(errorsOf(withSection("category_nav", { content: { body: "x" } }))).join()).toMatch(/no supporting text/);
    expect(Object.values(errorsOf(withSection("category_nav", { content: { ctaLabel: "x", ctaHref: "/shop" } }))).join()).toMatch(/no button/);
    expect(Object.values(errorsOf(withSection("trust", { content: { productSlugs: ["a"] } }))).join()).toMatch(/does not use chosen products/);
    const nine = Array.from({ length: 9 }, (_, i) => `p-${i}`);
    expect(Object.keys(errorsOf(withSection("featured_products", { content: { productSlugs: nine } }))).length).toBeGreaterThan(0);
    expect(Object.values(errorsOf(withSection("collection_grid", { content: { categorySlugs: ["a", "b"] } }))).join()).toMatch(/at most 1/);
  });
  it("a section can appear once and only types of the pack are allowed", () => {
    const c = baseConfig();
    const dup = { ...c, sections: [...c.sections, c.sections[0]!] };
    expect(validateHomeConfig(dup).ok).toBe(false);
    const gen = composeHome(general, RICH, { storeName: "Shop" });
    const withCollection = { ...gen, sections: [...gen.sections, { key: "collection_grid" as const, variant: "grid", visible: true, content: { categorySlugs: ["a"] } }] };
    expect(Object.values(errorsOf(withCollection)).join()).toMatch(/not part of the chosen design pack/);
  });
  it("hero image upload is not part of the config (no media library exists)", () => {
    expect(validateHomeConfig(withSection("hero", { content: { imageUrl: "https://example.com/a.jpg" } })).ok).toBe(false);
  });
});

describe("automatic composition", () => {
  const visible = (c: HomeConfig) => c.sections.filter((s) => s.visible).map((s) => s.key);
  it("empty store: only the hero is on, as a statement, and nothing is faked", () => {
    const c = composeHome(apparel, NONE, { storeName: "Aurora" });
    expect(visible(c)).toEqual(["hero"]);
    expect(c.sections[0]!.variant).toBe("statement");
    expect(c.sections[0]!.content.headline).toBe("Aurora");
  });
  it("hides sections with no data: best sellers without orders, trust without facts, promo without text, story without text", () => {
    const c = composeHome(apparel, RICH, { storeName: "Aurora" });
    const on = visible(c);
    expect(on).toEqual(expect.arrayContaining(["hero", "category_nav", "featured_products", "new_arrivals", "collection_grid"]));
    for (const k of ["best_sellers", "trust", "promo_banner", "brand_story"]) expect(on).not.toContain(k);
  });
  it("turns sections on as data appears", () => {
    const c = composeHome(apparel, { ...RICH, bestSellerCount: 4, trustFactCount: 2, hasAbout: true }, { storeName: "Aurora" });
    expect(visible(c)).toEqual(expect.arrayContaining(["best_sellers", "trust", "brand_story"]));
    expect(visible(c)).not.toContain("promo_banner");
  });
  it("keeps the pack's page hierarchy order and uses the tagline as the hero headline", () => {
    const c = composeHome(apparel, RICH, { storeName: "Aurora", tagline: "Made to be worn" });
    expect(c.sections.map((s) => s.key)).toEqual(apparel.sections.map((s) => s.type));
    expect(c.sections[0]!.content.headline).toBe("Made to be worn");
    expect(c.sections.find((s) => s.key === "collection_grid")!.content.categorySlugs).toEqual(["kurtas"]);
  });
  it("no link to the About page is offered when no About page is published", () => {
    const without = composeHome(apparel, RICH, { storeName: "A" }).sections.find((s) => s.key === "brand_story")!;
    expect(without.content.ctaHref).toBeUndefined();
    const withAbout = composeHome(apparel, { ...RICH, hasAbout: true }, { storeName: "A" }).sections.find((s) => s.key === "brand_story")!;
    expect(withAbout.content.ctaHref).toBe("/pages/about");
  });
  it("a composed config always validates against its pack", () => {
    for (const p of listPacks()) for (const d of [NONE, RICH, { ...RICH, bestSellerCount: 2, trustFactCount: 3, hasAbout: true }]) expect(validateHomeConfig(composeHome(p, d, { storeName: "S" })).ok).toBe(true);
  });
  it("is deterministic", () => {
    expect(composeHome(apparel, RICH, { storeName: "A" })).toEqual(composeHome(apparel, RICH, { storeName: "A" }));
  });
  it("sectionVisibility explains why a section will not show", () => {
    const s = (key: HomeConfig["sections"][number]["key"], content = {}) => ({ key, visible: true, variant: "x", content });
    expect(sectionVisibility(s("best_sellers"), NONE).reason).toMatch(/No orders yet/);
    expect(sectionVisibility(s("promo_banner"), RICH).show).toBe(false);
    expect(sectionVisibility(s("promo_banner", { headline: "Sale" }), RICH).show).toBe(true);
    expect(sectionVisibility({ ...s("hero"), visible: false }, RICH).show).toBe(false);
  });
});

describe("permission matrix", () => {
  it("designing is for owner, admin, manager; publishing only owner and admin", () => {
    for (const r of ["owner", "admin", "manager"] as const) expect(can(r, "storefront.design")).toBe(true);
    for (const r of ["staff", "analyst"] as const) expect(can(r, "storefront.design")).toBe(false);
    for (const r of ["owner", "admin"] as const) expect(can(r, "storefront.publish")).toBe(true);
    for (const r of ["manager", "staff", "analyst"] as const) expect(can(r, "storefront.publish")).toBe(false);
  });
});

/* ------------------------------------------------------------- rendering */

const ctx = (basePath = "/s/acme"): SfContext => ({ storeName: "Acme", slug: "acme", currency: "INR", basePath, href: makeHref(basePath) });
const card = (slug: string, name: string): PublicProductCard => ({ slug, name, category: null, currency: "INR", priceMinor: 49900, hasPriceRange: false, availability: "in_stock", stockLabel: "In stock" });
const data = (over: Partial<HomeData> = {}): HomeData => {
  const latest = ["a", "b", "c", "d", "e"].map((s) => card(s, `Product ${s}`));
  return {
    categories: [{ slug: "kurtas", name: "Kurtas", productCount: 3 }, { slug: "scarves", name: "Scarves", productCount: 2 }, { slug: "saris", name: "Saris", productCount: 1 }],
    latest,
    newArrivals: latest.slice(0, 2),
    bestSellers: [],
    aboutTeaser: "",
    trustFacts: [],
    chosen: {},
    byCategory: {},
    extras: { a: { colours: ["Red", "Blue"], sizes: ["S", "M"], isNew: true } },
    ...over,
  };
};
const render = (pack: DesignPack, config: HomeConfig, d: HomeData, c = ctx()) => renderToStaticMarkup(createElement(DesignedHome, { ctx: c, pack, config, data: d, storeName: "Acme" }));
const composed = (pack: DesignPack, d: HomeData, tweak?: (c: HomeConfig) => HomeConfig) => {
  const summary: DataSummary = { productCount: d.latest.length, categoryCount: d.categories.length, newArrivalCount: d.newArrivals.length, bestSellerCount: d.bestSellers.length, hasAbout: !!d.aboutTeaser, trustFactCount: d.trustFacts.length, richCategorySlugs: ["kurtas"] };
  const c = composeHome(pack, summary, { storeName: "Acme" });
  return tweak ? tweak(c) : c;
};
const setSection = (c: HomeConfig, key: string, patch: Record<string, unknown>): HomeConfig => ({ ...c, sections: c.sections.map((s) => (s.key === key ? ({ ...s, ...patch } as typeof s) : s)) });

describe("server rendering from real data", () => {
  it("the six hero variants are structurally different markup", () => {
    const d = data({ chosen: {} });
    const outputs = new Map<string, string>();
    for (const v of apparel.sections.find((s) => s.type === "hero")!.allowedVariants) {
      const html = render(apparel, setSection(composed(apparel, d), "hero", { variant: v }), d);
      expect(html).toContain(`data-variant="${v}"`);
      expect(html).toContain('id="sf-hero"');
      outputs.set(v, html.slice(html.indexOf('data-testid="home-section-hero"'), html.indexOf('data-testid="home-section-hero"') + 600));
    }
    expect(new Set(outputs.values()).size).toBe(outputs.size);
  });

  it("shows no section without data and never invents best sellers, reviews or trust claims", () => {
    const html = render(apparel, composed(apparel, data()), data());
    expect(html).not.toContain("home-section-best_sellers");
    expect(html).not.toContain("home-section-trust");
    expect(html).not.toContain("home-section-promo_banner");
    expect(html).not.toMatch(/review|testimonial|★|rated/i);
    expect(html).toContain("home-section-category_nav");
  });

  it("renders best sellers and trust only when the real data exists", () => {
    const d = data({ bestSellers: [card("a", "Product a")], trustFacts: [{ id: "cod", label: "Cash on delivery available" }, { id: "returns", label: "Read our returns policy", href: "/pages/returns" }] });
    const html = render(apparel, composed(apparel, d), d);
    expect(html).toContain("home-section-best_sellers");
    expect(html).toContain("Cash on delivery available");
    expect(html).toContain('href="/s/acme/pages/returns"');
  });

  it("uses a typographic panel when there are no images, never a photo", () => {
    const html = render(apparel, composed(apparel, data()), data());
    expect(html).not.toMatch(/<img/i);
    expect(html).toContain("aria-hidden");
  });

  it("apparel cards show New, colour count and sizes from real variants; the general pack stays plain", () => {
    const d = data();
    const a = render(apparel, composed(apparel, d), d);
    expect(a).toContain("2 colours");
    expect(a).toContain("Sizes S · M");
    expect(a).toContain(">New<");
    const g = render(general, composed(general, d), d);
    expect(g).not.toContain("2 colours");
    expect(g).not.toContain(">New<");
  });

  it("featured products: chosen products in the chosen order, missing ones skipped", () => {
    const d = data({ chosen: { c: card("c", "Chosen C"), a: card("a", "Chosen A") } });
    const cfg = setSection(composed(apparel, d), "featured_products", { variant: "grid", content: { headline: "The edit", productSlugs: ["c", "gone", "a"] } });
    const html = render(apparel, cfg, d);
    const section = html.slice(html.indexOf("home-section-featured_products"), html.indexOf("home-section-new_arrivals"));
    expect(section.indexOf("Chosen C")).toBeGreaterThan(-1);
    expect(section.indexOf("Chosen C")).toBeLessThan(section.indexOf("Chosen A"));
    expect(section).not.toContain("gone");
  });

  it("buttons: internal links follow the base path, https opens safely, unsafe stored values are dropped", () => {
    const d = data();
    const base = composed(apparel, d);
    const ok = render(apparel, setSection(base, "hero", { variant: "statement", content: { headline: "Hi", ctaLabel: "Shop", ctaHref: "/shop" } }), d, ctx(""));
    expect(ok).toContain('href="/shop"');
    const preview = render(apparel, setSection(base, "hero", { variant: "statement", content: { headline: "Hi", ctaLabel: "Shop", ctaHref: "/shop" } }), d, ctx("/app/stores/x/preview"));
    expect(preview).toContain('href="/app/stores/x/preview/shop"');
    const ext = render(apparel, setSection(base, "hero", { content: { headline: "Hi", ctaLabel: "Sale", ctaHref: "https://example.com/sale" } }), d);
    expect(ext).toContain('href="https://example.com/sale"');
    expect(ext).toContain('rel="noopener noreferrer"');
    // A hand-edited database row must never produce a script link.
    const evil = render(apparel, setSection(base, "hero", { content: { headline: "Hi", ctaLabel: "Go", ctaHref: "javascript:alert(1)" } }), d);
    expect(evil).not.toContain("javascript:");
  });

  it("merchant text is escaped", () => {
    const d = data();
    const html = render(apparel, setSection(composed(apparel, d), "hero", { content: { headline: "<img src=x onerror=alert(1)>" } }), d);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("an empty store shows one honest block, not fake products", () => {
    const d = data({ latest: [], newArrivals: [], categories: [] });
    const html = render(apparel, composed(apparel, d), d);
    expect(html).toContain("Products are on their way");
    expect(html).not.toContain("home-section-featured_products");
  });

  it("scroll rows are real, labelled, focusable regions", () => {
    const d = data();
    const html = render(apparel, setSection(composed(apparel, d), "new_arrivals", {}), d);
    expect(html).toContain('role="region"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("scrolls sideways");
  });
});

describe("composition avoids repeating the same products", () => {
  it("new arrivals is off by default when every product is new", () => {
    const all = composeHome(apparel, { ...RICH, productCount: 3, newArrivalCount: 3 }, { storeName: "A" });
    expect(all.sections.find((s) => s.key === "new_arrivals")!.visible).toBe(false);
    expect(all.sections.find((s) => s.key === "featured_products")!.visible).toBe(true);
  });
});
