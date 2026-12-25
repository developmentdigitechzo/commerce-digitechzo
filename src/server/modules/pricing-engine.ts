/**
 * Pure money rules for carts, orders and refunds. No I/O: everything here is integer arithmetic on
 * minor units, so it can be unit-tested exhaustively and reused by checkout, manual orders and refunds.
 *
 * Rounding (decision D-R1): every rounding is half-up on one minor unit. Tax is rounded per line (and
 * per component, e.g. CGST and SGST separately) and then summed; nothing is rounded on the order total.
 * Discount allocation (D-R2): a coupon is split across the eligible lines in proportion to their line
 * totals with the largest-remainder method; leftover minor units go to the largest remainders, ties to
 * the earlier line in a fixed (variant id) order. The shares always sum to the discount exactly.
 */

export const PPM_PER_BP = 100;

/** round(num / den) half-up for non-negative integers. */
export function divRoundHalfUp(num: number, den: number): number {
  if (den <= 0) throw new Error("divRoundHalfUp: denominator must be positive");
  return Math.floor((2 * num + den) / (2 * den));
}

/** Splits `total` across `weights` proportionally; exact sum; deterministic (largest remainder, earlier index wins ties). */
export function allocateProportionally(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  // BigInt: total * weight can exceed 2^53 for very large carts.
  const T = BigInt(total);
  const S = BigInt(sum);
  const base = weights.map((w) => Number((T * BigInt(w)) / S));
  let left = total - base.reduce((a, b) => a + b, 0);
  const order = weights
    .map((w, i) => ({ i, rem: (T * BigInt(w)) % S }))
    .filter((x) => weights[x.i]! > 0)
    .sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.i - b.i));
  for (let k = 0; left > 0 && order.length > 0; k = (k + 1) % order.length, left--) base[order[k]!.i]!++;
  return base;
}

export interface EngineLine {
  /** Stable key (variant id). Lines are processed in ascending key order wherever order matters. */
  key: string;
  productId: string;
  categoryId: string | null;
  lineTotalMinor: number;
  /** Product rate, else category rate, else null (use the destination's default). Basis points. */
  rateOverrideBp: number | null;
}

export interface EngineDiscount {
  type: "percentage" | "fixed";
  /** Basis points for percentage, minor units for fixed. */
  value: number;
  appliesTo: "all" | "products" | "categories";
  productIds: readonly string[];
  categoryIds: readonly string[];
}

export function discountEligible(line: Pick<EngineLine, "productId" | "categoryId">, d: EngineDiscount): boolean {
  if (d.appliesTo === "all") return true;
  if (d.appliesTo === "products") return d.productIds.includes(line.productId);
  return line.categoryId !== null && d.categoryIds.includes(line.categoryId);
}

export interface DiscountResult {
  amountMinor: number;
  /** Goods value the discount was calculated on. 0 = nothing in the cart qualifies. */
  eligibleMinor: number;
  perLine: Map<string, number>;
}

/** Never more than the eligible goods value, so a total can never go below zero. */
export function computeDiscount(lines: readonly EngineLine[], d: EngineDiscount | null): DiscountResult {
  const perLine = new Map<string, number>(lines.map((l) => [l.key, 0]));
  if (!d) return { amountMinor: 0, eligibleMinor: 0, perLine };
  const eligible = [...lines].filter((l) => discountEligible(l, d)).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const eligibleMinor = eligible.reduce((s, l) => s + l.lineTotalMinor, 0);
  if (eligibleMinor <= 0) return { amountMinor: 0, eligibleMinor: 0, perLine };
  const raw = d.type === "percentage" ? divRoundHalfUp(eligibleMinor * d.value, 10_000) : d.value;
  const amountMinor = Math.min(Math.max(raw, 0), eligibleMinor);
  const shares = allocateProportionally(amountMinor, eligible.map((l) => l.lineTotalMinor));
  eligible.forEach((l, i) => perLine.set(l.key, shares[i]!));
  return { amountMinor, eligibleMinor, perLine };
}

export interface TaxContext {
  /** Prices already contain tax: tax is reported but not added. */
  inclusive: boolean;
  /** Rate for anything without its own rate (store default, or the merchant's rate for the destination). */
  defaultRateBp: number;
  /** Label for a single-component tax (merchant's region label, or "Tax"). */
  label: string;
  /** Product / category rates apply (delivery inside the store's own country). */
  useOverrides: boolean;
  /** GST India: "intra" = CGST + SGST halves, "inter" = IGST, null = not GST. */
  gst: "intra" | "inter" | null;
  shippingTaxable: boolean;
}

export interface TaxComponent {
  label: string;
  ratePpm: number;
  baseMinor: number;
  amountMinor: number;
}

/**
 * Tax on one amount. `amountMinor` is what the buyer is charged for the line: net for exclusive prices,
 * gross (tax inside) for inclusive prices. Intra-state GST is two equal halves, each rounded on its own.
 */
export function taxComponents(amountMinor: number, rateBp: number, ctx: Pick<TaxContext, "inclusive" | "gst" | "label">): TaxComponent[] {
  if (rateBp <= 0 || amountMinor <= 0) return [];
  if (ctx.gst === "intra") {
    const half = ctx.inclusive ? divRoundHalfUp(amountMinor * rateBp, 2 * (10_000 + rateBp)) : divRoundHalfUp(amountMinor * rateBp, 20_000);
    const baseMinor = ctx.inclusive ? amountMinor - 2 * half : amountMinor;
    const ratePpm = (rateBp * PPM_PER_BP) / 2;
    return [
      { label: "CGST", ratePpm, baseMinor, amountMinor: half },
      { label: "SGST", ratePpm, baseMinor, amountMinor: half },
    ];
  }
  const tax = ctx.inclusive ? divRoundHalfUp(amountMinor * rateBp, 10_000 + rateBp) : divRoundHalfUp(amountMinor * rateBp, 10_000);
  return [{ label: ctx.gst === "inter" ? "IGST" : ctx.label, ratePpm: rateBp * PPM_PER_BP, baseMinor: ctx.inclusive ? amountMinor - tax : amountMinor, amountMinor: tax }];
}

export interface EngineInput {
  lines: readonly EngineLine[];
  discount: EngineDiscount | null;
  /** Delivery charge including any cash-on-delivery surcharge. */
  shippingMinor: number;
  tax: TaxContext;
}

export interface EngineLineResult {
  key: string;
  discountMinor: number;
  taxMinor: number;
  taxRateBp: number;
  components: TaxComponent[];
}

export interface EngineResult {
  subtotalMinor: number;
  discountMinor: number;
  discountEligibleMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  lines: EngineLineResult[];
  shippingTax: TaxComponent[];
}

/** The one place a cart becomes money: discount, then per-line tax on the discounted amount, then the total. */
export function computeOrderMoney(input: EngineInput): EngineResult {
  const { tax } = input;
  const subtotalMinor = input.lines.reduce((s, l) => s + l.lineTotalMinor, 0);
  const disc = computeDiscount(input.lines, input.discount);
  const lines: EngineLineResult[] = input.lines.map((l) => {
    const discountMinor = disc.perLine.get(l.key) ?? 0;
    const rateBp = tax.useOverrides && l.rateOverrideBp !== null ? l.rateOverrideBp : tax.defaultRateBp;
    const components = taxComponents(l.lineTotalMinor - discountMinor, rateBp, tax);
    return { key: l.key, discountMinor, taxRateBp: rateBp, components, taxMinor: components.reduce((s, c) => s + c.amountMinor, 0) };
  });
  const shippingTax = tax.shippingTaxable ? taxComponents(input.shippingMinor, tax.defaultRateBp, tax) : [];
  const taxMinor = lines.reduce((s, l) => s + l.taxMinor, 0) + shippingTax.reduce((s, c) => s + c.amountMinor, 0);
  const totalMinor = subtotalMinor - disc.amountMinor + input.shippingMinor + (tax.inclusive ? 0 : taxMinor);
  return { subtotalMinor, discountMinor: disc.amountMinor, discountEligibleMinor: disc.eligibleMinor, shippingMinor: input.shippingMinor, taxMinor, totalMinor, lines, shippingTax };
}

/** Groups components for display: one row per (label, rate). */
export function summarizeTax(components: readonly TaxComponent[]): { label: string; ratePpm: number; amountMinor: number }[] {
  const out = new Map<string, { label: string; ratePpm: number; amountMinor: number }>();
  for (const c of components) {
    const k = `${c.label}|${c.ratePpm}`;
    const row = out.get(k) ?? { label: c.label, ratePpm: c.ratePpm, amountMinor: 0 };
    row.amountMinor += c.amountMinor;
    out.set(k, row);
  }
  return [...out.values()].sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : a.ratePpm - b.ratePpm));
}

export const formatRatePpm = (ppm: number): string => `${Number((ppm / 10_000).toFixed(4))}%`;

/* ---------------------------------------------------------------- refunds */

export interface RefundableLine {
  quantity: number;
  lineTotalMinor: number;
  discountMinor: number;
  taxMinor: number;
}

/** What the buyer paid for a whole line: goods minus its discount share, plus its tax when tax was added on top. */
export function linePaidMinor(l: RefundableLine, taxInclusive: boolean): number {
  return l.lineTotalMinor - l.discountMinor + (taxInclusive ? 0 : l.taxMinor);
}

/**
 * Refund value of returning `quantity` units when `alreadyReturned` units of the line were refunded
 * before. Cumulative rounding: value(first n units) = round(paid * n / qty), so partial returns always
 * add up to exactly what was paid for the line and never more.
 */
export function lineRefundMinor(l: RefundableLine, taxInclusive: boolean, alreadyReturned: number, quantity: number): number {
  if (quantity <= 0 || alreadyReturned < 0 || alreadyReturned + quantity > l.quantity) throw new Error("lineRefundMinor: quantity out of range");
  const paid = linePaidMinor(l, taxInclusive);
  const upTo = (n: number) => divRoundHalfUp(paid * n, l.quantity);
  return upTo(alreadyReturned + quantity) - upTo(alreadyReturned);
}
