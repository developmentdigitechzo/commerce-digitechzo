import { SECTION_LIBRARY } from "./sections";
import type { DataSummary, DesignPack, HomeConfig, HomeSectionConfig, SectionContent, SectionType } from "./types";

export interface Visibility {
  show: boolean;
  /** Plain-language reason shown to the merchant when a section will not appear. */
  reason?: string;
}

/** Does the store have what this section needs? Pure; used by composition, the editor and the renderer. */
export function sectionVisibility(s: Pick<HomeSectionConfig, "key" | "visible" | "content" | "variant">, d: DataSummary): Visibility {
  if (!s.visible) return { show: false, reason: "Turned off." };
  const c = s.content;
  switch (SECTION_LIBRARY[s.key].needs) {
    case "none":
      if (s.key === "hero" && s.variant === "trio" && d.categoryCount < 3) return { show: true, reason: "Needs 3 categories with products, so it shows as a centred statement until then." };
      return { show: true };
    case "products":
      return d.productCount > 0 ? { show: true } : { show: false, reason: "No products are for sale yet." };
    case "categories":
      return d.categoryCount > 0 ? { show: true } : { show: false, reason: "No category has products yet." };
    case "new_arrivals":
      if (d.newArrivalCount === 0) return { show: false, reason: "No products were added recently." };
      return d.newArrivalCount >= d.productCount ? { show: true, reason: "All your products are new, so this repeats Featured products." } : { show: true };
    case "best_sellers":
      return d.bestSellerCount > 0 ? { show: true } : { show: false, reason: "No orders yet, so there are no best sellers to show." };
    case "story":
      return c.body?.trim() || d.hasAbout ? { show: true } : { show: false, reason: "Write a short story, or publish your About page." };
    case "trust_facts":
      return d.trustFactCount > 0 ? { show: true } : { show: false, reason: "Nothing to state yet. Turn on cash on delivery or publish a shipping or returns page." };
    case "promo_text":
      return c.headline?.trim() ? { show: true } : { show: false, reason: "Write the message to show it." };
    case "category_pick":
      return (c.categorySlugs?.length ?? 0) > 0 ? { show: true } : { show: false, reason: "Choose a category." };
  }
}

export interface ComposeOptions {
  storeName: string;
  tagline?: string;
}

function copyFor(pack: DesignPack, type: SectionType, opts: ComposeOptions, hasAbout = true): SectionContent {
  const c = { ...(pack.copy[type] ?? {}) };
  if (type === "hero") c.headline = opts.tagline?.trim() || opts.storeName;
  const out: SectionContent = {};
  if (c.headline) out.headline = c.headline;
  if (c.body) out.body = c.body;
  // A link to the About page is only offered when that page is published (no dead links).
  if (c.ctaLabel && c.ctaHref && !(c.ctaHref === "/pages/about" && !hasAbout)) {
    out.ctaLabel = c.ctaLabel;
    out.ctaHref = c.ctaHref;
  }
  return out;
}

/**
 * Automatic composition: take the pack's default order, set default variants (with a few data-aware
 * choices), and turn on only the sections whose data exists. Pure and deterministic.
 */
export function composeHome(pack: DesignPack, data: DataSummary, opts: ComposeOptions): HomeConfig {
  const sections: HomeSectionConfig[] = pack.sections.map((rule) => {
    let variant = rule.defaultVariant;
    const allow = (v: string) => rule.allowedVariants.includes(v);
    if (rule.type === "hero" && data.productCount === 0 && allow("statement")) variant = "statement";
    if (rule.type === "category_nav" && data.categoryCount > 0 && data.categoryCount < 3 && allow("tiles")) variant = "tiles";
    if (rule.type === "featured_products" && data.productCount < 4 && allow("grid")) variant = "grid";
    const content = copyFor(pack, rule.type, opts, data.hasAbout);
    if (rule.type === "collection_grid" && data.richCategorySlugs[0]) content.categorySlugs = [data.richCategorySlugs[0]];
    const draft: HomeSectionConfig = { key: rule.type, variant, visible: rule.defaultVisible, content };
    // "New arrivals" is only on by default when it is a real subset; with an all-new catalogue it would repeat the featured row.
    const repeats = rule.type === "new_arrivals" && data.newArrivalCount >= data.productCount;
    return { ...draft, visible: rule.defaultVisible && !repeats && sectionVisibility(draft, data).show };
  });
  return { schema: 1, packId: pack.id, packVersion: pack.version, paletteId: pack.defaultPalette, footerVariant: pack.defaultFooter, sections };
}

/** Which pack sections are missing from a config (older config, pack gained a section). Appended hidden. */
export function withMissingSections(config: HomeConfig, pack: DesignPack): HomeConfig {
  const have = new Set(config.sections.map((s) => s.key));
  const extra: HomeSectionConfig[] = pack.sections
    .filter((r) => !have.has(r.type))
    .map((r) => ({ key: r.type, variant: r.defaultVariant, visible: false, content: copyFor(pack, r.type, { storeName: "" }) }));
  return extra.length === 0 ? config : { ...config, sections: [...config.sections, ...extra] };
}
