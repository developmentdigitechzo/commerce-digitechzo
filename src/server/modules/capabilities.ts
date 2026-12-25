/**
 * Capability registry (strategy spec section 7, "Capability registry"). Code-defined and typed.
 *
 * Status truthfulness: `available` means the capability really exists in this code base and is tested.
 * Everything else is `planned` and the UI must say "Planned". Never flip a status without the feature
 * being built, permission-safe, tenant-safe and tested.
 */
export const CAPABILITY_LAYERS = ["core", "archetype", "industry", "addon"] as const;
export type CapabilityLayer = (typeof CAPABILITY_LAYERS)[number];
export type CapabilityStatus = "available" | "planned";

export interface CapabilityDef {
  key: string;
  name: string;
  description: string;
  layer: CapabilityLayer;
  /** Enabled for every store without a template choosing it. Only available core capabilities may default on. */
  defaultEnabled: boolean;
  /** Capability keys that must be part of the same resolved template. */
  dependencies: readonly string[];
  status: CapabilityStatus;
}

const c = (
  key: string,
  name: string,
  layer: CapabilityLayer,
  status: CapabilityStatus,
  description: string,
  opts: { defaultEnabled?: boolean; dependencies?: string[] } = {},
): CapabilityDef => ({ key, name, description, layer, status, defaultEnabled: opts.defaultEnabled ?? false, dependencies: opts.dependencies ?? [] });

export const CAPABILITIES: readonly CapabilityDef[] = [
  // L0 core, built
  c("catalogue", "Products and categories", "core", "available", "Create products and categories; draft, active and archived states.", { defaultEnabled: true }),
  c("variants", "Variants", "core", "available", "Sellable variants with SKU, price override and free-text option values.", { defaultEnabled: true, dependencies: ["catalogue"] }),
  c("inventory", "Stock ledger", "core", "available", "On-hand stock per variant with an append-only movement ledger.", { defaultEnabled: true, dependencies: ["variants"] }),
  c("storefront", "Public storefront", "core", "available", "Browse a published store, pages and theme settings.", { defaultEnabled: true, dependencies: ["catalogue"] }),
  c("orders", "Orders", "core", "available", "Order placement, order and payment states, cancel and restock. Merchant order screens are not built yet.", { defaultEnabled: true, dependencies: ["inventory"] }),
  c("shipping_flat", "Flat shipping fee", "core", "available", "One flat fee with an optional free-shipping threshold. Zero until you set it.", { defaultEnabled: true, dependencies: ["orders"] }),
  c("tax_flat", "Single tax rate", "core", "available", "One tax rate you enter yourself, shown inclusive or exclusive. Zero until you set it.", { defaultEnabled: true, dependencies: ["orders"] }),
  c("cod_payment", "Cash on delivery", "core", "available", "Cash-on-delivery as a payment method. Off until you switch it on.", { defaultEnabled: true, dependencies: ["orders"] }),
  c("event_intake", "Event intake", "core", "available", "Receive events from a connected website with an API key.", { defaultEnabled: true }),
  c("automation_engine", "Automation engine", "core", "available", "Triggers, delays and internal tasks. Messages cannot be sent until a provider is connected.", { defaultEnabled: true, dependencies: ["event_intake"] }),
  // L0 core, not built
  c("online_payments", "Online payments", "core", "planned", "Card, UPI and wallet payments through a payment provider."),
  c("returns", "Returns and refunds", "core", "planned", "Return requests, receiving, refunds and restock rules.", { dependencies: ["orders"] }),
  c("shipping_zones", "Shipping zones and carriers", "core", "planned", "Zone-based rates, pincode checks and carrier labels.", { dependencies: ["orders"] }),
  c("coupons", "Discounts and coupons", "core", "planned", "Coupon codes and automatic discounts.", { dependencies: ["orders"] }),
  c("message_sending", "Customer messages", "core", "planned", "Send email or WhatsApp messages through a connected provider.", { dependencies: ["event_intake"] }),
  c("media_upload", "Product images", "core", "available", "Upload product photos from a phone or computer; they are checked, resized and shown on the storefront.", { dependencies: ["catalogue"] }),
  // L1 archetype: variant-led retail
  c("variant_options", "Variant options", "archetype", "available", "Record option values such as Size and Colour on each variant (free text).", { dependencies: ["variants"] }),
  c("product_attribute_definitions", "Product attribute definitions", "archetype", "planned", "Templates record attribute definitions (fabric, care, fit). Product forms do not use them yet.", { dependencies: ["catalogue"] }),
  c("option_axis_definitions", "Option axis definitions", "archetype", "planned", "Templates record option axes such as Size and Colour. Variant forms do not use them yet.", { dependencies: ["variant_options"] }),
  // L2 industry: apparel
  c("size_colour_matrix", "Size and colour matrix", "industry", "planned", "Create all size x colour variants of a product in one step.", { dependencies: ["option_axis_definitions", "inventory"] }),
  c("size_chart", "Size charts", "industry", "planned", "Attach a size chart to products.", { dependencies: ["catalogue"] }),
  c("low_stock_by_size", "Low stock by size", "industry", "planned", "Low-stock view broken down by size and colour.", { dependencies: ["inventory", "variant_options"] }),
  c("pre_orders", "Pre-orders", "industry", "planned", "Accept orders for items before stock arrives.", { dependencies: ["inventory", "orders"] }),
  c("exchange_first_returns", "Exchange-first returns", "industry", "planned", "Offer a size or colour exchange before a refund.", { dependencies: ["returns", "variant_options"] }),
  c("back_in_stock_alerts", "Back-in-stock alerts", "industry", "planned", "Let shoppers ask to be told when a sold-out size returns.", { dependencies: ["inventory", "message_sending"] }),
  c("collection_drops", "Collection drops", "industry", "planned", "Scheduled releases of a new collection.", { dependencies: ["catalogue"] }),
  c("sell_through_analytics", "Sell-through by size and colour", "industry", "planned", "Report how fast each size and colour sells.", { dependencies: ["orders", "variant_options"] }),
  // Add-ons
  c("ai_config_assistant", "AI configuration assistant", "addon", "planned", "Suggest a store setup from plain-language answers. Merchant approval always required.", { dependencies: [] }),
];

const BY_KEY = new Map(CAPABILITIES.map((x) => [x.key, x]));
export const getCapability = (key: string): CapabilityDef | undefined => BY_KEY.get(key);
export const isKnownCapability = (key: string): boolean => BY_KEY.has(key);
export const CAPABILITY_ORDER = new Map(CAPABILITIES.map((x, i) => [x.key, i]));
export const sortCapabilityKeys = (keys: Iterable<string>): string[] =>
  [...keys].sort((a, b) => (CAPABILITY_ORDER.get(a) ?? 999) - (CAPABILITY_ORDER.get(b) ?? 999) || a.localeCompare(b));
export const defaultEnabledCapabilityKeys = (): string[] => CAPABILITIES.filter((x) => x.defaultEnabled).map((x) => x.key);

/** Registry self-check used by tests and by the pack resolver: unique keys, known deps, no available -> planned dependency. */
export function validateCapabilityRegistry(list: readonly CapabilityDef[] = CAPABILITIES): string[] {
  const errors: string[] = [];
  const map = new Map<string, CapabilityDef>();
  for (const cap of list) {
    if (map.has(cap.key)) errors.push(`Duplicate capability ${cap.key}.`);
    map.set(cap.key, cap);
  }
  for (const cap of list) {
    if (cap.defaultEnabled && (cap.status !== "available" || cap.layer !== "core")) errors.push(`${cap.key}: only available core capabilities may be enabled by default.`);
    for (const d of cap.dependencies) {
      const dep = map.get(d);
      if (!dep) errors.push(`${cap.key}: unknown dependency ${d}.`);
      else if (cap.status === "available" && dep.status !== "available") errors.push(`${cap.key}: an available capability cannot depend on planned ${d}.`);
      if (d === cap.key) errors.push(`${cap.key}: depends on itself.`);
    }
  }
  return errors;
}
