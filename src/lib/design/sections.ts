import type { SectionDef, SectionType, UnavailableSection } from "./types";

/**
 * The section library: fixed registry of section types, each with real layout variants.
 * Variants differ in structure (columns, order, density, scroll behaviour), not just colour.
 * Merchants choose among variants; they never write CSS or HTML.
 */
export const SECTION_LIBRARY: Record<SectionType, SectionDef> = {
  hero: {
    type: "hero",
    label: "Hero",
    description: "The first thing shoppers see: your message and one main button.",
    needs: "none",
    fields: { headline: true, body: true, cta: true, products: 1, categories: 0 },
    variants: [
      { id: "split", label: "Split", description: "Message on the left, a large lettered panel on the right." },
      { id: "fullbleed", label: "Full width", description: "One wide band with large type, left aligned, no side panel." },
      { id: "statement", label: "Centred statement", description: "Centred text only. Best when you have few products." },
      { id: "trio", label: "Three collections", description: "Headline above three category tiles. Needs 3 categories with products." },
      { id: "spotlight", label: "Product spotlight", description: "Features one product you choose, with its price and a link." },
      { id: "offer", label: "Offer strip", description: "A slim strip for one message and one button." },
    ],
  },
  category_nav: {
    type: "category_nav",
    label: "Category navigation",
    description: "Links to your categories that have products.",
    needs: "categories",
    fields: { headline: true, body: false, cta: false, products: 0, categories: 8 },
    variants: [
      { id: "tiles", label: "Tiles", description: "Large rectangular tiles with the category name." },
      { id: "circles", label: "Circles", description: "Round lettered badges in a row, scrolls sideways on phones." },
      { id: "text_list", label: "Text list", description: "A plain list of names. The lightest option." },
      { id: "with_counts", label: "With counts", description: "Tiles that also show how many products each category has." },
    ],
  },
  featured_products: {
    type: "featured_products",
    label: "Featured products",
    description: "Products you choose. If you choose none, your newest products are shown.",
    needs: "products",
    fields: { headline: true, body: false, cta: true, products: 8, categories: 0 },
    variants: [
      { id: "grid", label: "Grid", description: "Even grid, 2 columns on phones and 4 on desktop." },
      { id: "rail", label: "Sideways scroll", description: "One row that scrolls sideways, with the next card peeking in." },
      { id: "lookbook", label: "Lookbook", description: "One large lead product beside a smaller grid." },
    ],
  },
  collection_grid: {
    type: "collection_grid",
    label: "Collection grid",
    description: "Products from one category you choose.",
    needs: "category_pick",
    fields: { headline: true, body: false, cta: true, products: 0, categories: 1 },
    variants: [
      { id: "grid", label: "Grid", description: "Even grid of the category's products." },
      { id: "staggered", label: "Staggered", description: "Alternate cards sit lower on desktop for an editorial rhythm." },
      { id: "list", label: "Compact list", description: "One product per row with a small lettered tile. Dense and quick to scan." },
    ],
  },
  new_arrivals: {
    type: "new_arrivals",
    label: "New arrivals",
    description: "Products added recently. Appears only when you have recent products.",
    needs: "new_arrivals",
    fields: { headline: true, body: false, cta: true, products: 0, categories: 0 },
    variants: [
      { id: "grid", label: "Grid", description: "Even grid of recent products." },
      { id: "rail", label: "Sideways scroll", description: "One row that scrolls sideways." },
    ],
  },
  best_sellers: {
    type: "best_sellers",
    label: "Best sellers",
    description: "Ranked by real orders. Hidden until your store has orders.",
    needs: "best_sellers",
    fields: { headline: true, body: false, cta: true, products: 0, categories: 0 },
    variants: [
      { id: "grid", label: "Grid", description: "Even grid, top seller first." },
      { id: "rail", label: "Sideways scroll", description: "One row that scrolls sideways." },
      { id: "ranked", label: "Ranked list", description: "Numbered rows, 1 to 5." },
    ],
  },
  promo_banner: {
    type: "promo_banner",
    label: "Promo banner",
    description: "One message you write, such as a sale or a delivery note. Hidden until you write it.",
    needs: "promo_text",
    fields: { headline: true, body: true, cta: true, products: 0, categories: 0 },
    variants: [
      { id: "band", label: "Colour band", description: "Full width band in the primary colour." },
      { id: "card", label: "Card", description: "A bordered card with text and a button side by side." },
      { id: "outline", label: "Outline", description: "A quiet outlined strip, centred." },
    ],
  },
  brand_story: {
    type: "brand_story",
    label: "Brand story",
    description: "A short story about your brand. Uses your text, or your published About page.",
    needs: "story",
    fields: { headline: true, body: true, cta: true, products: 0, categories: 0 },
    variants: [
      { id: "text", label: "Text", description: "Left aligned heading and paragraph." },
      { id: "centered", label: "Centred", description: "Centred paragraph in a narrow column." },
      { id: "split_quote", label: "Large quote", description: "Heading as a large pull quote beside the paragraph." },
    ],
  },
  trust: {
    type: "trust",
    label: "Shopping assurance",
    description: "Facts taken from your real settings, such as cash on delivery and published policies. Never invented.",
    needs: "trust_facts",
    fields: { headline: true, body: false, cta: false, products: 0, categories: 0 },
    variants: [
      { id: "icons_row", label: "Row", description: "Facts side by side with a check mark." },
      { id: "text_only", label: "Text only", description: "A plain stacked list." },
    ],
  },
};

export const UNAVAILABLE_SECTIONS: UnavailableSection[] = [
  { id: "editorial", label: "Editorial and blog stories", reason: "Your blog has its own page. A homepage section for blog stories is not built yet." },
  { id: "reviews", label: "Customer reviews and testimonials", reason: "Reviews you approve show on product pages. A homepage section for them is not built yet." },
  { id: "newsletter", label: "Email signup", reason: "A homepage signup form is not built yet, and no email provider is connected." },
];

export function sectionDef(type: SectionType): SectionDef {
  return SECTION_LIBRARY[type];
}

export function variantIds(type: SectionType): string[] {
  return SECTION_LIBRARY[type].variants.map((v) => v.id);
}
