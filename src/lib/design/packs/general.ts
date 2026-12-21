import type { DesignPack } from "../types";

const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/**
 * General retail. A neutral, compact pack that proves the engine is data-driven: same sections and
 * renderers as Apparel with different tokens, density, card style and defaults. No industry logic anywhere.
 */
export const GENERAL_PACK: DesignPack = {
  id: "general-retail",
  version: 1,
  name: "General retail",
  description: "Neutral and compact: sans-serif type, softly rounded corners and plain product cards. Works for any kind of store.",
  industryHints: [],
  palettes: [
    {
      id: "slate",
      label: "Slate",
      tokens: {
        bg: "#ffffff",
        surface: "#f4f5f6",
        text: "#171a1d",
        muted: "#555b62",
        primary: "#1d2733",
        onPrimary: "#ffffff",
        accent: "#c4cad1",
        accentText: "#0f6b62",
        border: "#dfe2e6",
        announcementBg: "#1d2733",
        announcementText: "#ffffff",
      },
    },
    {
      id: "teal",
      label: "Teal",
      tokens: {
        bg: "#ffffff",
        surface: "#eef5f4",
        text: "#12201f",
        muted: "#4a5b59",
        primary: "#0f5c56",
        onPrimary: "#ffffff",
        accent: "#9ccbc5",
        accentText: "#0f5c56",
        border: "#d5e3e1",
        announcementBg: "#0f5c56",
        announcementText: "#ffffff",
      },
    },
  ],
  defaultPalette: "slate",
  typography: {
    display: SANS,
    body: SANS,
    scale: { hero: "clamp(2rem, 5.5vw, 3.5rem)", h2: "clamp(1.375rem, 2.8vw, 1.875rem)", h3: "1.125rem", lead: "1rem" },
    tracking: { display: "-0.02em", label: "0.06em" },
    labelUppercase: false,
  },
  spacing: { sections: "regular", cards: "tight" },
  radius: "8px",
  productCard: { style: "plain", aspect: "1 / 1", showColourCount: false, showSizes: false, newWindowDays: 14 },
  sections: [
    { type: "hero", allowedVariants: ["statement", "split", "offer", "spotlight"], defaultVariant: "statement", defaultVisible: true },
    { type: "category_nav", allowedVariants: ["tiles", "with_counts", "text_list"], defaultVariant: "tiles", defaultVisible: true },
    { type: "featured_products", allowedVariants: ["grid", "rail"], defaultVariant: "grid", defaultVisible: true },
    { type: "new_arrivals", allowedVariants: ["grid", "rail"], defaultVariant: "grid", defaultVisible: true },
    { type: "best_sellers", allowedVariants: ["grid", "ranked", "rail"], defaultVariant: "grid", defaultVisible: true },
    { type: "promo_banner", allowedVariants: ["band", "card", "outline"], defaultVariant: "band", defaultVisible: true },
    { type: "brand_story", allowedVariants: ["text", "centered"], defaultVariant: "text", defaultVisible: true },
    { type: "trust", allowedVariants: ["icons_row", "text_only"], defaultVariant: "icons_row", defaultVisible: true },
  ],
  mobile: { productColumns: 2, categoryScroll: false, compactHero: false },
  defaultFooter: "compact",
  imagery: {
    hero: "Wide 3:2 image with a clear subject. Leave space for text.",
    product: "Square 1:1 on a plain background, one clear product per image.",
    category: "Square crop, consistent background.",
  },
  copy: {
    hero: { headline: "", body: "", ctaLabel: "Shop now", ctaHref: "/shop" },
    category_nav: { headline: "Categories" },
    featured_products: { headline: "Featured", ctaLabel: "View all", ctaHref: "/shop" },
    new_arrivals: { headline: "New in", ctaLabel: "View all", ctaHref: "/shop" },
    best_sellers: { headline: "Best sellers", ctaLabel: "View all", ctaHref: "/shop" },
    brand_story: { headline: "About us", ctaLabel: "Read more", ctaHref: "/pages/about" },
    trust: { headline: "Good to know" },
  },
};
