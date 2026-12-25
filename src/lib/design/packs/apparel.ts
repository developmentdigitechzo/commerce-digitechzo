import type { DesignPack } from "../types";

const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif';
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/**
 * Apparel & Fashion. Fashion conventions, not a recoloured generic template:
 * square corners, airy spacing, a serif display face with wide-tracked small capitals for labels,
 * portrait 4:5 product tiles with colour and size information, lookbook and circle navigation layouts,
 * and an edit-led order (hero, categories, the edit, new, story, assurance).
 */
export const APPAREL_PACK: DesignPack = {
  id: "apparel-fashion",
  version: 1,
  name: "Apparel & Fashion",
  description: "Editorial and airy: serif headlines, square corners, portrait product tiles with colour and size notes, and lookbook layouts.",
  industryHints: ["apparel", "fashion", "clothing", "clothes", "garment", "wear", "saree", "kurta", "boutique", "textile", "hijab", "dress"],
  palettes: [
    {
      id: "ivory-ink",
      label: "Ivory and ink",
      tokens: {
        bg: "#faf8f4",
        surface: "#f0ece4",
        text: "#1b1b19",
        muted: "#58564f",
        primary: "#1b1b19",
        onPrimary: "#faf8f4",
        accent: "#b08968",
        accentText: "#7a5636",
        border: "#dcd6c9",
        announcementBg: "#1b1b19",
        announcementText: "#faf8f4",
      },
    },
    {
      id: "sage-linen",
      label: "Sage and linen",
      tokens: {
        bg: "#f7f6f1",
        surface: "#e8ece1",
        text: "#1f2a22",
        muted: "#4f5a50",
        primary: "#2f4a3a",
        onPrimary: "#f7f6f1",
        accent: "#9bb08f",
        accentText: "#3f6246",
        border: "#d3dac8",
        announcementBg: "#2f4a3a",
        announcementText: "#f7f6f1",
      },
    },
    {
      id: "rose-clay",
      label: "Rose and clay",
      tokens: {
        bg: "#fdf7f5",
        surface: "#f6e8e3",
        text: "#2b1a18",
        muted: "#664b46",
        primary: "#7a2f3a",
        onPrimary: "#fdf7f5",
        accent: "#d19a8e",
        accentText: "#8a3f35",
        border: "#ead4cd",
        announcementBg: "#7a2f3a",
        announcementText: "#fdf7f5",
      },
    },
  ],
  defaultPalette: "ivory-ink",
  typography: {
    display: SERIF,
    body: SANS,
    scale: { hero: "clamp(2.5rem, 7vw, 4.75rem)", h2: "clamp(1.625rem, 3.4vw, 2.25rem)", h3: "1.25rem", lead: "1.0625rem" },
    tracking: { display: "-0.01em", label: "0.18em" },
    labelUppercase: true,
  },
  spacing: { sections: "roomy", cards: "regular" },
  radius: "0px",
  productCard: { style: "portrait_detail", aspect: "4 / 5", showColourCount: true, showSizes: true, newWindowDays: 30 },
  sections: [
    { type: "hero", allowedVariants: ["split", "fullbleed", "statement", "trio", "spotlight", "offer"], defaultVariant: "split", defaultVisible: true },
    { type: "category_nav", allowedVariants: ["circles", "tiles", "text_list", "with_counts"], defaultVariant: "circles", defaultVisible: true },
    { type: "featured_products", allowedVariants: ["lookbook", "grid", "rail"], defaultVariant: "lookbook", defaultVisible: true },
    { type: "new_arrivals", allowedVariants: ["rail", "grid"], defaultVariant: "rail", defaultVisible: true },
    { type: "promo_banner", allowedVariants: ["band", "card", "outline"], defaultVariant: "outline", defaultVisible: true },
    { type: "best_sellers", allowedVariants: ["ranked", "grid", "rail"], defaultVariant: "grid", defaultVisible: true },
    { type: "collection_grid", allowedVariants: ["staggered", "grid", "list"], defaultVariant: "staggered", defaultVisible: true },
    { type: "brand_story", allowedVariants: ["split_quote", "centered", "text"], defaultVariant: "split_quote", defaultVisible: true },
    { type: "trust", allowedVariants: ["icons_row", "text_only"], defaultVariant: "icons_row", defaultVisible: true },
  ],
  mobile: { productColumns: 2, categoryScroll: true, compactHero: true },
  defaultFooter: "columns",
  imagery: {
    hero: "Portrait 4:5 or wide 3:2, natural light, the garment in movement. Leave quiet space for the headline.",
    product: "Portrait 4:5 on a plain background, full length first, then a detail of fabric or stitching.",
    category: "Square crop, one garment per category, same background across all categories.",
  },
  copy: {
    hero: { headline: "", body: "Considered pieces, made to be worn on repeat.", ctaLabel: "Shop the collection", ctaHref: "/shop" },
    category_nav: { headline: "Shop by category" },
    featured_products: { headline: "The edit", ctaLabel: "See everything", ctaHref: "/shop" },
    collection_grid: { headline: "In focus", ctaLabel: "View the collection", ctaHref: "/shop" },
    new_arrivals: { headline: "Just arrived", ctaLabel: "See all new", ctaHref: "/shop" },
    best_sellers: { headline: "Most loved", ctaLabel: "Shop all", ctaHref: "/shop" },
    brand_story: { headline: "Our story", ctaLabel: "Read more", ctaHref: "/pages/about" },
    trust: { headline: "Shop with confidence" },
  },
};
