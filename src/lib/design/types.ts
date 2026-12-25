/**
 * Design engine types. Everything industry-specific is DATA (a DesignPack); nothing in the engine
 * branches on an industry name. Packs are code-defined, versioned and validated by `validatePack`.
 */

export const SECTION_TYPES = [
  "hero",
  "category_nav",
  "featured_products",
  "collection_grid",
  "new_arrivals",
  "best_sellers",
  "promo_banner",
  "brand_story",
  "trust",
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export const FOOTER_VARIANTS = ["columns", "centered", "compact"] as const;
export type FooterVariant = (typeof FOOTER_VARIANTS)[number];

/** What a section needs before it can be shown. A section without its data is hidden, never faked. */
export type DataNeed = "none" | "products" | "categories" | "new_arrivals" | "best_sellers" | "story" | "trust_facts" | "promo_text" | "category_pick";

export interface VariantDef {
  id: string;
  label: string;
  /** One plain sentence about the layout (shown in the variant picker). */
  description: string;
}

export interface SectionFields {
  headline: boolean;
  body: boolean;
  cta: boolean;
  /** Max hand-picked products; 0 = the field is not offered. */
  products: number;
  /** Max hand-picked categories; 0 = not offered. */
  categories: number;
}

export interface SectionDef {
  type: SectionType;
  label: string;
  description: string;
  variants: VariantDef[];
  fields: SectionFields;
  needs: DataNeed;
}

/** Homepage sections the merchant may expect but that are not built (the feature itself may exist elsewhere, e.g. the blog). Listed in the editor as unavailable, never rendered. */
export interface UnavailableSection {
  id: string;
  label: string;
  reason: string;
}

export interface PackTokens {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  primary: string;
  onPrimary: string;
  accent: string;
  accentText: string;
  border: string;
  announcementBg: string;
  announcementText: string;
}

export interface Palette {
  id: string;
  label: string;
  tokens: PackTokens;
}

export type SpacingScale = "tight" | "regular" | "roomy";
export type CardStyle = "portrait_detail" | "plain";

export interface PackSectionRule {
  type: SectionType;
  /** Variants the merchant may pick for this pack; every id must exist in the section library. */
  allowedVariants: string[];
  defaultVariant: string;
  /** Shown in the default composition when its data exists. */
  defaultVisible: boolean;
}

export interface SectionCopy {
  headline?: string;
  body?: string;
  ctaLabel?: string;
  ctaHref?: string;
}

export interface DesignPack {
  id: string;
  version: number;
  name: string;
  /** Merchant-facing description of who the pack is for. */
  description: string;
  /** Lower-case words (from the brand profile industry) that make the engine suggest this pack. */
  industryHints: string[];
  palettes: Palette[];
  defaultPalette: string;
  typography: {
    display: string;
    body: string;
    /** CSS font-size values for the scale. */
    scale: { hero: string; h2: string; h3: string; lead: string };
    /** CSS letter-spacing values. */
    tracking: { display: string; label: string };
    labelUppercase: boolean;
  };
  spacing: { sections: SpacingScale; cards: SpacingScale };
  radius: string;
  productCard: {
    style: CardStyle;
    /** CSS aspect ratio of the media tile, e.g. "4 / 5". */
    aspect: string;
    showColourCount: boolean;
    showSizes: boolean;
    /** Days a product counts as "New" after creation. */
    newWindowDays: number;
  };
  /** Sections in default page hierarchy order. */
  sections: PackSectionRule[];
  mobile: {
    productColumns: 1 | 2;
    /** Category navigation scrolls sideways on phones instead of wrapping. */
    categoryScroll: boolean;
    /** Smaller hero type on phones so the first product row is reachable in two scrolls. */
    compactHero: boolean;
  };
  defaultFooter: FooterVariant;
  /** Recommended image guidance shown in the editor. Text only. */
  imagery: { hero: string; product: string; category: string };
  /** Industry wording used for default section text. Merchants can edit all of it. */
  copy: Partial<Record<SectionType, SectionCopy>>;
}

/* ---------------------------------------------------------------- stored config */

export interface SectionContent {
  headline?: string;
  body?: string;
  ctaLabel?: string;
  ctaHref?: string;
  productSlugs?: string[];
  categorySlugs?: string[];
}

export interface HomeSectionConfig {
  key: SectionType;
  variant: string;
  visible: boolean;
  content: SectionContent;
}

export interface HomeConfig {
  schema: 1;
  packId: string;
  packVersion: number;
  paletteId: string;
  footerVariant: FooterVariant;
  sections: HomeSectionConfig[];
}

/** Counts and ids of what the store really has. Used by composition and by the editor's "will it show" hints. */
export interface DataSummary {
  productCount: number;
  categoryCount: number;
  newArrivalCount: number;
  bestSellerCount: number;
  hasAbout: boolean;
  trustFactCount: number;
  /** Public categories with at least 3 products, biggest first. */
  richCategorySlugs: string[];
}
