/**
 * Cart pricing: THE single source of pricing truth (checkout, manual orders and refunds all read what
 * priceCart produced). Coupon, delivery charge and tax are applied here and nowhere else; the arithmetic
 * itself is the pure pricing-engine. Prices come ONLY from the catalogue (active product, non-archived variant, variant
 * override rule); the client supplies variant ids and quantities and nothing else. Stock problems are
 * reported per line instead of thrown, so a storefront can show them next to the item.
 */
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { categories, inventoryLevels, products, stores, tenants, variants, type OrderShippingMethod, type Store } from "@/server/db/schema";
import { onlinePaymentProviderId } from "@/server/payments";
import { DomainError } from "./errors";
import { MAX_LINE_QUANTITY, MAX_LINES, MAX_MINOR, assertUuid, parse } from "./order-core";
import { DEFAULT_COMMERCE_SETTINGS, readCommerceSettings, type CommerceSettingsView } from "./order-settings";
import { couponProblemMessage, findCouponForCart } from "./discounts";
import { computeOrderMoney, summarizeTax, type TaxComponent, type TaxContext } from "./pricing-engine";
import { readShippingConfig } from "./shipping";
import { needsMoreAddress, pickZone, ratePrice } from "./shipping-rules";
import { matchTaxRate, readTaxRates } from "./tax";

export const cartLinesSchema = z
  .array(
    z.object({
      variantId: z.uuid("Invalid item."),
      quantity: z
        .number({ error: "Enter a quantity." })
        .int("Quantity must be a whole number.")
        .min(1, "Quantity must be at least 1.")
        .max(MAX_LINE_QUANTITY, `You can buy at most ${MAX_LINE_QUANTITY} of one item at a time.`),
    }),
  )
  .min(1, "Your cart is empty.")
  .max(MAX_LINES, `A cart can hold at most ${MAX_LINES} different items.`);
export type CartLineInput = z.input<typeof cartLinesSchema>[number];

export type QuoteProblemCode = "unavailable" | "sold_out" | "insufficient_stock";
export interface QuoteProblem {
  code: QuoteProblemCode;
  message: string;
  /** Units that can currently be bought; absent for "unavailable". */
  available?: number;
}

export interface QuoteLine {
  variantId: string;
  quantity: number;
  /** Null when the item cannot be bought at all ("unavailable": nothing about it is revealed). */
  productId: string | null;
  productName: string | null;
  variantSku: string | null;
  variantTitle: string | null;
  optionValues: Record<string, string>;
  unitPriceMinor: number | null;
  lineTotalMinor: number | null;
  trackStock: boolean;
  /** On-hand units; null when stock is not limiting (untracked or backorders allowed). */
  available: number | null;
  problem: QuoteProblem | null;
  /** This line's share of the coupon. */
  discountMinor: number;
  taxMinor: number;
  taxRateBp: number;
  hsnCode: string | null;
}

export interface ShippingOption {
  /** Rate id, "flat" (store-wide flat fee) or "pickup". */
  id: string;
  kind: OrderShippingMethod["kind"];
  name: string;
  priceMinor: number;
  /** Added when the buyer pays cash on delivery. */
  codFeeMinor: number;
  etaText: string | null;
}

export interface QuoteShipping {
  /** "flat": the store has no delivery zones and charges its one flat fee everywhere. "zones": zones decide. */
  mode: "flat" | "zones";
  /** ok = a method is selected; address_needed = zones exist but no address yet; undeliverable = no method for this address. */
  status: "ok" | "address_needed" | "undeliverable";
  options: ShippingOption[];
  selectedId: string | null;
}

export interface QuoteDestination {
  country: string;
  stateCode?: string | null;
  postalCode?: string | null;
}

export interface QuoteOptions {
  couponCode?: string | null;
  destination?: QuoteDestination | null;
  shippingOptionId?: string | null;
  paymentMethod?: "cod" | "online" | null;
  /** Contact for the per-customer coupon cap. */
  contact?: { email?: string | null; phone?: string | null } | null;
  now?: Date;
}

export interface Quote {
  storeId: string;
  currency: string;
  lines: QuoteLine[];
  subtotalMinor: number;
  /** Coupon discount on goods. */
  discountMinor: number;
  /** Delivery charge including codFeeMinor. 0 while no method is selected. */
  shippingMinor: number;
  codFeeMinor: number;
  taxMinor: number;
  totalMinor: number;
  /** Default rate for the destination (line rates can differ: see taxLines). */
  taxRateBp: number;
  /** When true the tax is already inside the prices and is not added to the total. */
  taxInclusive: boolean;
  /** Tax grouped by label and rate, for display. */
  taxLines: { label: string; ratePpm: number; amountMinor: number }[];
  /** Every tax component as it will be stored on the order. variantId null = delivery charge. */
  taxComponents: (TaxComponent & { variantId: string | null })[];
  /** True while no delivery address is known: the split and rate can still change. */
  taxEstimated: boolean;
  freeShippingOverMinor: number | null;
  /** The applied coupon, or null. */
  coupon: { code: string; amountMinor: number } | null;
  /** Why a supplied code was not applied. Null when none was supplied or it was applied. */
  couponError: string | null;
  shipping: QuoteShipping;
  /** True only when every line can be bought as requested. */
  orderable: boolean;
  paymentMethods: { cod: boolean; online: boolean };
  /** Internal: the discount row behind `coupon` (id only). */
  couponId: string | null;
}

/** Thrown at checkout when the cart changed under the buyer; carries a fresh quote with the problems. */
export class CartNotOrderableError extends DomainError {
  constructor(
    public readonly quote: Quote,
    message = "Some items in your cart changed. Review your cart and try again.",
  ) {
    super("conflict", message);
    this.name = "CartNotOrderableError";
  }
}

export interface Totals {
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
}

const flatFee = (goodsMinor: number, s: CommerceSettingsView) => (s.freeShippingOverMinor !== null && goodsMinor >= s.freeShippingOverMinor ? 0 : s.shippingFlatMinor);

/**
 * Totals for a cart of one goods amount under the store-wide flat fee and default tax rate (no coupon, no
 * zones). Same engine as priceCart: tax is rounded half-up on goods and on delivery separately.
 */
export function computeTotals(subtotalMinor: number, s: CommerceSettingsView): Totals {
  const shippingMinor = flatFee(subtotalMinor, s);
  const r = computeOrderMoney({
    lines: [{ key: "goods", productId: "", categoryId: null, lineTotalMinor: subtotalMinor, rateOverrideBp: null }],
    discount: null,
    shippingMinor,
    tax: { inclusive: s.taxInclusive, defaultRateBp: s.taxRateBp, label: "Tax", useOverrides: false, gst: null, shippingTaxable: s.shippingTaxable ?? true },
  });
  if (r.totalMinor > MAX_MINOR) throw new DomainError("validation", "This order is too large. Reduce the quantities and try again.");
  return { shippingMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor };
}

export type StoreForOrders = Pick<Store, "id" | "tenantId"> & { currency: string; country?: string | null; name?: string; slug?: string | null; timezone?: string | null };

/**
 * Resolves a store for PUBLIC use. Unknown, foreign-mode and unparseable ids are plain not_found;
 * a store that exists but is not open gives a clear "unavailable" reason.
 */
export async function loadOrderableStore(db: Db, storeId: string): Promise<StoreForOrders> {
  assertUuid(storeId, "Store");
  const [row] = await db
    .select({ store: stores, tenantStatus: tenants.status })
    .from(stores)
    .innerJoin(tenants, eq(tenants.id, stores.tenantId))
    .where(eq(stores.id, storeId))
    .limit(1);
  if (!row || row.store.mode !== "native") throw new DomainError("not_found", "Store not found.");
  const { store } = row;
  if (row.tenantStatus !== "active") throw new DomainError("unavailable", "This store is not taking orders right now.");
  if (store.status === "draft") throw new DomainError("unavailable", "This store is not open for orders yet.");
  if (store.status === "paused") throw new DomainError("unavailable", "This store is not taking orders right now.");
  if (store.status !== "active") throw new DomainError("unavailable", "This store is closed.");
  if (!store.currency) throw new DomainError("unavailable", "This store is not ready to take orders.");
  return { id: store.id, tenantId: store.tenantId, currency: store.currency, country: store.country, name: store.name, slug: store.slug, timezone: store.timezone };
}

export function methodsAvailable(s: CommerceSettingsView): { cod: boolean; online: boolean } {
  return { cod: s.codEnabled, online: s.onlinePaymentEnabled && onlinePaymentProviderId() !== null };
}

/** Validates and merges duplicate variants. Limits are validation errors; stock is not. */
export function normalizeCartLines(input: unknown): { variantId: string; quantity: number }[] {
  return mergeCartLines(parse(cartLinesSchema, input));
}

export function mergeCartLines(lines: CartLineInput[]): { variantId: string; quantity: number }[] {
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.variantId, (merged.get(l.variantId) ?? 0) + l.quantity);
  for (const [variantId, quantity] of merged) {
    if (quantity > MAX_LINE_QUANTITY) {
      throw new DomainError("validation", `You can buy at most ${MAX_LINE_QUANTITY} of one item at a time.`, { [`lines.${variantId}`]: "Too many of one item." });
    }
  }
  return [...merged].map(([variantId, quantity]) => ({ variantId, quantity }));
}

export const PICKUP_OPTION_ID = "pickup";
export const FLAT_OPTION_ID = "flat";

/**
 * Tax rules for a destination (decision D-T1):
 *  - no address yet, or store pickup: taxed as a sale at the store's own location (an estimate until the address is known);
 *  - GST India mode + delivery inside India: product rate, else category rate, else the store default; CGST + SGST
 *    when the destination state is the seller's state, IGST otherwise;
 *  - everything else: the merchant's rate for that country/region if one exists, else the store default. Product and
 *    category rates apply only to deliveries inside the store's own country.
 */
export function taxContextFor(
  settings: CommerceSettingsView,
  storeCountry: string | null | undefined,
  dest: QuoteDestination | null,
  regionRate: { label: string; rateBp: number } | null,
): TaxContext {
  const home = (storeCountry ?? "").toUpperCase();
  const country = (dest?.country ?? home).toUpperCase();
  const domestic = !home || country === home;
  const base = { inclusive: settings.taxInclusive, shippingTaxable: settings.shippingTaxable ?? true, useOverrides: domestic };
  if ((settings.taxMode ?? "simple") === "gst_india" && country === "IN" && settings.originState) {
    const state = dest ? (dest.stateCode ?? "").toUpperCase() : settings.originState;
    return { ...base, defaultRateBp: settings.taxRateBp, label: "GST", gst: state === settings.originState ? "intra" : "inter" };
  }
  return { ...base, defaultRateBp: regionRate?.rateBp ?? settings.taxRateBp, label: regionRate?.label ?? "Tax", gst: null };
}

/** Prices already-normalized lines against the catalogue. Works on a db handle or a transaction. */
export async function priceCart(
  db: Db,
  store: StoreForOrders,
  settingsIn: CommerceSettingsView,
  lines: { variantId: string; quantity: number }[],
  opts: QuoteOptions = {},
): Promise<Quote> {
  const settings = { ...DEFAULT_COMMERCE_SETTINGS, ...settingsIn };
  const now = opts.now ?? new Date();
  const rows = await db
    .select({
      variant: variants,
      product: products,
      categoryTaxRateBp: categories.taxRateBp,
      categoryHsn: categories.hsnCode,
      onHand: inventoryLevels.onHand,
      allowNegative: inventoryLevels.allowNegative,
    })
    .from(variants)
    .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
    .leftJoin(categories, and(eq(categories.tenantId, products.tenantId), eq(categories.storeId, products.storeId), eq(categories.id, products.categoryId)))
    .leftJoin(
      inventoryLevels,
      and(
        eq(inventoryLevels.tenantId, variants.tenantId),
        eq(inventoryLevels.storeId, variants.storeId),
        eq(inventoryLevels.variantId, variants.id),
      ),
    )
    .where(
      and(
        eq(variants.tenantId, store.tenantId),
        eq(variants.storeId, store.id),
        inArray(
          variants.id,
          lines.map((l) => l.variantId),
        ),
      ),
    );
  const byId = new Map(rows.map((r) => [r.variant.id, r]));

  const out: QuoteLine[] = lines.map((l) => {
    const r = byId.get(l.variantId);
    if (!r || r.variant.archivedAt || r.product.status !== "active" || (r.variant.priceOverrideMinor ?? r.product.basePriceMinor) <= 0) {
      return {
        variantId: l.variantId,
        quantity: l.quantity,
        productId: null,
        productName: null,
        variantSku: null,
        variantTitle: null,
        optionValues: {},
        unitPriceMinor: null,
        lineTotalMinor: null,
        trackStock: false,
        available: null,
        problem: { code: "unavailable", message: "This item is no longer available." },
        discountMinor: 0,
        taxMinor: 0,
        taxRateBp: 0,
        hsnCode: null,
      };
    }
    const unit = r.variant.priceOverrideMinor ?? r.product.basePriceMinor;
    const limited = r.variant.trackStock && !(r.allowNegative ?? false);
    const onHand = r.onHand ?? 0;
    let problem: QuoteProblem | null = null;
    if (limited && onHand <= 0) problem = { code: "sold_out", message: "Sold out.", available: 0 };
    else if (limited && l.quantity > onHand) {
      problem = { code: "insufficient_stock", message: `Only ${onHand} left.`, available: onHand };
    }
    return {
      variantId: l.variantId,
      quantity: l.quantity,
      productId: r.product.id,
      productName: r.product.name,
      variantSku: r.variant.sku,
      variantTitle: r.variant.title,
      optionValues: r.variant.optionValues,
      unitPriceMinor: unit,
      lineTotalMinor: unit * l.quantity,
      trackStock: r.variant.trackStock,
      available: limited ? onHand : null,
      problem,
      discountMinor: 0,
      taxMinor: 0,
      taxRateBp: 0,
      hsnCode: r.product.hsnCode ?? r.categoryHsn ?? null,
    };
  });

  const priced = out.filter((l) => l.lineTotalMinor !== null);
  const subtotalMinor = priced.reduce((s, l) => s + l.lineTotalMinor!, 0);
  if (subtotalMinor > MAX_MINOR) throw new DomainError("validation", "This order is too large. Reduce the quantities and try again.");
  const engineLines = priced.map((l) => {
    const r = byId.get(l.variantId)!;
    return { key: l.variantId, productId: r.product.id, categoryId: r.product.categoryId, lineTotalMinor: l.lineTotalMinor!, rateOverrideBp: r.product.taxRateBp ?? r.categoryTaxRateBp ?? null };
  });

  // Coupon: looked up and rule-checked here; the amount comes from the engine.
  let couponError: string | null = null;
  let coupon: Awaited<ReturnType<typeof findCouponForCart>>["discount"] = null;
  if (opts.couponCode && opts.couponCode.trim() !== "") {
    const found = await findCouponForCart(db, { tenantId: store.tenantId, storeId: store.id }, opts.couponCode, { now, subtotalMinor, contact: opts.contact });
    if (found.problem) couponError = couponProblemMessage(found.problem, found.row, store.currency);
    else coupon = found.discount;
  }
  const preview = computeOrderMoney({ lines: engineLines, discount: coupon, shippingMinor: 0, tax: { inclusive: false, defaultRateBp: 0, label: "Tax", useOverrides: false, gst: null, shippingTaxable: false } });
  if (coupon && preview.discountEligibleMinor === 0) {
    couponError = couponProblemMessage("not_applicable", null, store.currency);
    coupon = null;
  }
  const goodsMinor = subtotalMinor - (coupon ? preview.discountMinor : 0);

  // Delivery: the store-wide flat fee while no zone is enabled, otherwise the most specific zone for the address.
  const dest = opts.destination ? { country: opts.destination.country.toUpperCase(), stateCode: opts.destination.stateCode?.toUpperCase() || null, postalCode: opts.destination.postalCode ?? null } : null;
  const zones = (await readShippingConfig(db, store.tenantId, store.id)).filter((z0) => z0.enabled);
  const options: ShippingOption[] = [];
  const mode: QuoteShipping["mode"] = zones.length === 0 ? "flat" : "zones";
  if (mode === "flat") {
    options.push({ id: FLAT_OPTION_ID, kind: "flat", name: "Delivery", priceMinor: flatFee(goodsMinor, settings), codFeeMinor: 0, etaText: null });
  } else if (dest) {
    const zone = pickZone(zones, dest);
    const allWeighed = priced.every((l) => byId.get(l.variantId)!.variant.weightGrams !== null);
    const weightGrams = allWeighed ? priced.reduce((s, l) => s + byId.get(l.variantId)!.variant.weightGrams! * l.quantity, 0) : null;
    for (const rate of zone?.rates ?? []) {
      const price = ratePrice(rate, { goodsMinor, weightGrams });
      if (price !== null) options.push({ id: rate.id, kind: "rate", name: rate.name, priceMinor: price, codFeeMinor: rate.codFeeMinor, etaText: rate.etaText });
    }
    options.sort((a, b) => a.priceMinor - b.priceMinor || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1));
  }
  if (settings.pickupEnabled) options.push({ id: PICKUP_OPTION_ID, kind: "pickup", name: "Store pickup", priceMinor: 0, codFeeMinor: 0, etaText: settings.pickupInstructions ?? null });
  const wanted = opts.shippingOptionId ? options.find((o) => o.id === opts.shippingOptionId) : undefined;
  // Pickup is only ever the buyer's (or staff's) own choice: an address that cannot be served must not turn into one.
  const selected = wanted ?? (mode === "flat" || dest ? options.find((o) => o.kind !== "pickup") : undefined) ?? null;
  const shipping: QuoteShipping = {
    mode,
    status: selected ? "ok" : mode === "zones" && (!dest || needsMoreAddress(zones, dest)) ? "address_needed" : "undeliverable",
    options,
    selectedId: selected?.id ?? null,
  };
  const codFeeMinor = selected && opts.paymentMethod === "cod" ? selected.codFeeMinor : 0;
  const shippingMinor = (selected?.priceMinor ?? 0) + codFeeMinor;

  // Tax: pickup is a sale at the store, so it is taxed like "no address yet".
  const taxDest = selected?.kind === "pickup" ? null : dest;
  const regionRate = taxDest ? matchTaxRate(await readTaxRates(db, store.tenantId, store.id), taxDest.country, taxDest.stateCode) : null;
  const tax = taxContextFor(settings, store.country, taxDest, regionRate);
  const money = computeOrderMoney({ lines: engineLines, discount: coupon, shippingMinor, tax });
  if (money.totalMinor > MAX_MINOR) throw new DomainError("validation", "This order is too large. Reduce the quantities and try again.");
  const lineMoney = new Map(money.lines.map((l) => [l.key, l]));
  for (const l of out) {
    const m = lineMoney.get(l.variantId);
    if (!m || l.lineTotalMinor === null) continue;
    l.discountMinor = m.discountMinor;
    l.taxMinor = m.taxMinor;
    l.taxRateBp = m.taxRateBp;
  }
  const taxComponents = [...money.lines.flatMap((l) => l.components.map((c) => ({ ...c, variantId: l.key as string | null }))), ...money.shippingTax.map((c) => ({ ...c, variantId: null }))];

  return {
    storeId: store.id,
    currency: store.currency,
    lines: out,
    subtotalMinor,
    discountMinor: money.discountMinor,
    shippingMinor,
    codFeeMinor,
    taxMinor: money.taxMinor,
    totalMinor: money.totalMinor,
    taxRateBp: tax.defaultRateBp,
    taxInclusive: settings.taxInclusive,
    taxLines: summarizeTax(taxComponents),
    taxComponents,
    taxEstimated: !dest && selected?.kind !== "pickup",
    freeShippingOverMinor: mode === "flat" ? settings.freeShippingOverMinor : null,
    coupon: coupon ? { code: coupon.code, amountMinor: money.discountMinor } : null,
    couponError,
    couponId: coupon?.id ?? null,
    shipping,
    orderable: out.every((l) => l.problem === null),
    paymentMethods: methodsAvailable(settings),
  };
}

const quoteOptionsSchema = z
  .object({
    couponCode: z.string().max(64).nullish(),
    destination: z
      .object({
        country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
        stateCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,10}$/).nullish(),
        postalCode: z.string().trim().max(20).nullish(),
      })
      .nullish(),
    shippingOptionId: z.string().max(40).nullish(),
    paymentMethod: z.enum(["cod", "online"]).nullish(),
    contact: z.object({ email: z.string().trim().toLowerCase().max(254).nullish(), phone: z.string().trim().max(40).nullish() }).nullish(),
  })
  .default({});
export type QuoteOptionsInput = z.input<typeof quoteOptionsSchema>;

/**
 * PUBLIC cart quote (no user context). The store is the only identity: tenant comes from it.
 * Throws for structural problems (empty/oversized cart, bad quantity, closed store); reports sold-out,
 * short-stock and withdrawn items per line, and a coupon or delivery problem in the quote itself.
 */
export async function quoteCart(db: Db, storeId: string, lines: CartLineInput[], options: QuoteOptionsInput = {}): Promise<Quote> {
  const normalized = normalizeCartLines(lines);
  const opts = parse(quoteOptionsSchema, options);
  const store = await loadOrderableStore(db, storeId);
  const settings = await readCommerceSettings(db, store.tenantId, store.id);
  return priceCart(db, store, settings, normalized, { ...opts, contact: opts.contact ? { email: opts.contact.email, phone: normalizeQuotePhone(opts.contact.phone) } : null });
}

/** Same normalisation as checkout (strip spaces and punctuation), so the per-customer cap matches stored contacts. */
export function normalizeQuotePhone(v: string | null | undefined): string | null {
  const s = (v ?? "").replace(/[\s().-]/g, "");
  return /^\+?[0-9]{7,15}$/.test(s) ? s : null;
}
