/**
 * Built-in template packs. Pure data validated by `buildPackSet` when first used.
 * Layers: base (L0) -> archetype (L1) -> industry (L2). Add a new industry by adding data here, not code.
 *
 * Rules for pack authors: never put shipping fees, tax rates, legal text or compliance claims in a pack
 * (the schema rejects them); list a capability that is not built only as planned (the registry decides).
 */
import { buildPackSet, resolveTemplate, type PackSet, type ResolvedTemplate, type TemplatePackInput } from "./template-pack";

export const BASE_TEMPLATE_ID = "base";

const base: TemplatePackInput = {
  id: BASE_TEMPLATE_ID,
  version: 1,
  kind: "base",
  extends: null,
  name: "Base store",
  description: "The neutral starting point every new store gets: three starter categories and inert commerce settings.",
  // Must stay equal to DEFAULT_CATEGORIES in store-template.ts (a test checks this).
  categories: [
    { slug: "new-arrivals", name: "New arrivals" },
    { slug: "featured", name: "Featured" },
    { slug: "sale", name: "Sale" },
  ],
  onboarding: {
    headline: "Start with the basics",
    summary: "Add your products, set shipping and tax yourself, review your store pages, then publish.",
    steps: ["Add your first product", "Set shipping and tax if they apply to you", "Review and publish your store pages"],
  },
};

const variantRetail: TemplatePackInput = {
  id: "variant-led-retail",
  version: 1,
  kind: "archetype",
  extends: BASE_TEMPLATE_ID,
  name: "Variant-led retail",
  description: "Shared pattern for products sold in sizes, colours or other options.",
  attributes: [{ key: "brand", label: "Brand", type: "text", required: false }],
  capabilities: { enable: ["variant_options", "product_attribute_definitions", "option_axis_definitions"], disable: [] },
  catalogueSuggestions: { track_stock_by_default: true },
  onboarding: {
    headline: "Sell products with options",
    summary: "Add each product once, then add a variant for every option combination you stock.",
    steps: [],
  },
};

const apparel: TemplatePackInput = {
  id: "apparel-fashion",
  version: 1,
  kind: "industry",
  extends: "variant-led-retail",
  name: "Apparel & Fashion",
  description: "Clothing and fashion: size and colour options, fabric / care / fit details, and apparel categories.",
  attributes: [
    { key: "fabric", label: "Fabric", type: "text", required: false, help: "For example cotton, linen, polyester blend." },
    { key: "care", label: "Care instructions", type: "text", required: false, help: "For example machine wash cold." },
    { key: "fit", label: "Fit", type: "select", options: ["Regular", "Slim", "Relaxed", "Oversized"], required: false },
  ],
  optionAxes: [
    { key: "size", label: "Size", values: ["S", "M", "L", "XL", "XXL"], freeText: false },
    { key: "colour", label: "Colour", values: [], freeText: true },
  ],
  categories: [
    { slug: "women", name: "Women" },
    { slug: "men", name: "Men" },
    { slug: "kids", name: "Kids" },
    { slug: "ethnic-wear", name: "Ethnic wear" },
    { slug: "accessories", name: "Accessories" },
  ],
  // Display preference only. No tax rate is set; the merchant enters their own rate and takes their own tax advice.
  commerceSettings: { taxInclusive: true },
  catalogueSuggestions: { variant_title_format: "{size} / {colour}" },
  capabilities: {
    enable: [
      "returns",
      "message_sending",
      "size_colour_matrix",
      "size_chart",
      "low_stock_by_size",
      "pre_orders",
      "exchange_first_returns",
      "back_in_stock_alerts",
      "collection_drops",
      "sell_through_analytics",
    ],
    disable: [],
  },
  automationRecipes: [
    { key: "back_in_stock_notice", title: "Back-in-stock notice", description: "Tell a shopper when the size they wanted is available again. Needs a messaging provider and back-in-stock alerts." },
    { key: "exchange_offer", title: "Exchange offer on return request", description: "Offer a different size or colour before a refund. Needs exchange-first returns." },
  ],
  suggestions: { country: "IN", currency: "INR", note: "Suggested for stores in India: show prices tax-inclusive if that is how you price. This changes display only; enter your own tax rate and check it with your tax advisor." },
  onboarding: {
    headline: "Set up your clothing store",
    summary: "Your store gets apparel categories and size and colour definitions. Add products, then a variant for each size and colour you stock.",
    steps: ["Add a product and describe fabric, care and fit", "Add a variant for each size and colour, with stock", "Set your own shipping and tax, then publish"],
  },
};

let cached: PackSet | undefined;
/** Validated on first use; throws TemplateError if a built-in pack is invalid. */
export function builtInPacks(): PackSet {
  return (cached ??= buildPackSet([base, variantRetail, apparel]));
}

/** Packs a merchant can choose from (industry packs). Base is applied automatically at provisioning. */
export function selectableTemplateIds(packs: PackSet = builtInPacks()): string[] {
  return [...packs.values()].filter((p) => p.kind === "industry").map((p) => p.id);
}

export function resolveBuiltIn(id: string): ResolvedTemplate {
  return resolveTemplate(builtInPacks(), id);
}
