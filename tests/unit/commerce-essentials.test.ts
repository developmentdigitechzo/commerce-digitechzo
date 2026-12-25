import { describe, expect, it } from "vitest";
import { zonedLocalToUtc, utcToZonedLocal } from "@/lib/zoned-time";
import { couponRuleProblem, normalizeCouponCode } from "@/server/modules/discounts";
import { invoiceKind } from "@/server/modules/order-invoice";
import { returnWindow } from "@/server/modules/order-returns";
import {
  allocateProportionally,
  computeDiscount,
  computeOrderMoney,
  divRoundHalfUp,
  lineRefundMinor,
  linePaidMinor,
  summarizeTax,
  taxComponents,
  type EngineLine,
  type TaxContext,
} from "@/server/modules/pricing-engine";
import { pickZone, ratePrice, zoneSpecificity } from "@/server/modules/shipping-rules";
import { canTransition, returnTransitions } from "@/server/modules/state-machines";
import { matchTaxRate } from "@/server/modules/tax";

const line = (key: string, total: number, over: Partial<EngineLine> = {}): EngineLine => ({ key, productId: `p-${key}`, categoryId: null, lineTotalMinor: total, rateOverrideBp: null, ...over });
const noTax: TaxContext = { inclusive: false, defaultRateBp: 0, label: "Tax", useOverrides: true, gst: null, shippingTaxable: true };

describe("rounding (D-R1): half-up on one minor unit", () => {
  it("rounds .5 up and below .5 down", () => {
    expect(divRoundHalfUp(5, 10)).toBe(1);
    expect(divRoundHalfUp(4, 10)).toBe(0);
    expect(divRoundHalfUp(15, 10)).toBe(2);
    expect(divRoundHalfUp(14, 10)).toBe(1);
    expect(divRoundHalfUp(0, 7)).toBe(0);
  });
  it("refuses a zero denominator", () => {
    expect(() => divRoundHalfUp(1, 0)).toThrow();
  });
});

describe("discount allocation (D-R2): largest remainder, exact sum, deterministic", () => {
  it("always sums to the discount", () => {
    for (const [total, weights] of [
      [100, [333, 333, 334]],
      [1, [1, 1, 1]],
      [999, [1, 2, 3, 4]],
      [50, [0, 10, 0, 30]],
    ] as [number, number[]][]) {
      expect(allocateProportionally(total, weights).reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
  it("gives leftover units to the largest remainder, ties to the earlier line", () => {
    expect(allocateProportionally(1, [1, 1, 1])).toEqual([1, 0, 0]);
    expect(allocateProportionally(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateProportionally(10, [0, 5, 5])).toEqual([0, 5, 5]);
  });
  it("does not lose precision on very large amounts", () => {
    const shares = allocateProportionally(2_000_000_000, [2_000_000_000, 1_999_999_999]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(2_000_000_000);
  });
  it("is independent of the order the lines arrive in", () => {
    const d = { type: "fixed" as const, value: 100, appliesTo: "all" as const, productIds: [], categoryIds: [] };
    const a = computeDiscount([line("a", 1000), line("b", 1000), line("c", 1000)], d);
    const b = computeDiscount([line("c", 1000), line("a", 1000), line("b", 1000)], d);
    expect([...a.perLine.entries()].sort()).toEqual([...b.perLine.entries()].sort());
    expect(a.perLine.get("a")).toBe(34);
  });
});

describe("coupon amount", () => {
  it("percentage is rounded half-up on the eligible goods", () => {
    const d = { type: "percentage" as const, value: 1500, appliesTo: "all" as const, productIds: [], categoryIds: [] };
    expect(computeDiscount([line("a", 333)], d).amountMinor).toBe(50); // 49.95 -> 50
  });
  it("a fixed amount never exceeds the eligible goods, so the total cannot go below zero", () => {
    const d = { type: "fixed" as const, value: 99_999, appliesTo: "all" as const, productIds: [], categoryIds: [] };
    const r = computeOrderMoney({ lines: [line("a", 500)], discount: d, shippingMinor: 0, tax: noTax });
    expect(r.discountMinor).toBe(500);
    expect(r.totalMinor).toBe(0);
  });
  it("only selected products or categories are discounted", () => {
    const lines = [line("a", 1000, { productId: "P1" }), line("b", 3000, { productId: "P2", categoryId: "C1" })];
    const byProduct = computeDiscount(lines, { type: "percentage", value: 1000, appliesTo: "products", productIds: ["P1"], categoryIds: [] });
    expect(byProduct.amountMinor).toBe(100);
    expect(byProduct.perLine.get("b")).toBe(0);
    const byCategory = computeDiscount(lines, { type: "percentage", value: 1000, appliesTo: "categories", productIds: [], categoryIds: ["C1"] });
    expect(byCategory.perLine.get("b")).toBe(300);
    const none = computeDiscount(lines, { type: "percentage", value: 1000, appliesTo: "categories", productIds: [], categoryIds: ["C9"] });
    expect(none).toMatchObject({ amountMinor: 0, eligibleMinor: 0 });
  });
});

describe("coupon windows and caps (pure rules)", () => {
  const base = { enabled: true, startsAt: null, endsAt: null, usageLimit: null, usedCount: 0, minOrderMinor: 0 };
  const now = new Date("2026-06-01T10:00:00Z");
  it("checks the window with an inclusive start and exclusive end", () => {
    expect(couponRuleProblem({ ...base, startsAt: new Date("2026-06-01T10:00:00Z") }, { now, subtotalMinor: 1 })).toBeNull();
    expect(couponRuleProblem({ ...base, startsAt: new Date("2026-06-01T10:00:01Z") }, { now, subtotalMinor: 1 })).toBe("not_started");
    expect(couponRuleProblem({ ...base, endsAt: new Date("2026-06-01T10:00:00Z") }, { now, subtotalMinor: 1 })).toBe("expired");
    expect(couponRuleProblem({ ...base, endsAt: new Date("2026-06-01T10:00:01Z") }, { now, subtotalMinor: 1 })).toBeNull();
  });
  it("checks disabled, cap and minimum order", () => {
    expect(couponRuleProblem({ ...base, enabled: false }, { now, subtotalMinor: 1 })).toBe("invalid");
    expect(couponRuleProblem({ ...base, usageLimit: 2, usedCount: 2 }, { now, subtotalMinor: 1 })).toBe("used_up");
    expect(couponRuleProblem({ ...base, usageLimit: 2, usedCount: 1 }, { now, subtotalMinor: 1 })).toBeNull();
    expect(couponRuleProblem({ ...base, minOrderMinor: 500 }, { now, subtotalMinor: 499 })).toBe("min_order");
    expect(couponRuleProblem({ ...base, minOrderMinor: 500 }, { now, subtotalMinor: 500 })).toBeNull();
  });
  it("codes are case-insensitive and reject spaces and odd characters", () => {
    expect(normalizeCouponCode(" save10 ")).toBe("SAVE10");
    expect(normalizeCouponCode("sa ve")).toBeNull();
    expect(normalizeCouponCode("ab")).toBeNull();
    expect(normalizeCouponCode(42)).toBeNull();
  });
  it("store-local times convert to the right instant", () => {
    expect(zonedLocalToUtc("2026-12-20T10:30", "Asia/Kolkata")?.toISOString()).toBe("2026-12-20T05:00:00.000Z");
    expect(utcToZonedLocal(new Date("2026-12-20T05:00:00Z"), "Asia/Kolkata")).toBe("2026-12-20T10:30");
    expect(zonedLocalToUtc("2026-02-30T10:30", "Asia/Kolkata")).toBeNull();
    expect(zonedLocalToUtc("nonsense", "Asia/Kolkata")).toBeNull();
  });
});

describe("tax (D-T1)", () => {
  it("intra-state GST is two equal halves, each rounded on its own", () => {
    const c = taxComponents(999, 500, { inclusive: false, gst: "intra", label: "Tax" });
    // 5% of 9.99 = 0.4995; each half 0.24975 -> 0.25
    expect(c).toEqual([
      { label: "CGST", ratePpm: 25_000, baseMinor: 999, amountMinor: 25 },
      { label: "SGST", ratePpm: 25_000, baseMinor: 999, amountMinor: 25 },
    ]);
  });
  it("inter-state GST is one IGST component", () => {
    expect(taxComponents(10_000, 1800, { inclusive: false, gst: "inter", label: "Tax" })).toEqual([{ label: "IGST", ratePpm: 180_000, baseMinor: 10_000, amountMinor: 1800 }]);
  });
  it("inclusive prices: tax is taken out of the price and the base is the rest", () => {
    const [c] = taxComponents(11_800, 1800, { inclusive: true, gst: null, label: "VAT" });
    expect(c).toEqual({ label: "VAT", ratePpm: 180_000, baseMinor: 10_000, amountMinor: 1800 });
    const halves = taxComponents(11_800, 1800, { inclusive: true, gst: "intra", label: "Tax" });
    expect(halves.map((h) => h.amountMinor)).toEqual([900, 900]);
    expect(halves[0]!.baseMinor).toBe(10_000);
  });
  it("is rounded per line and then summed (not on the order total)", () => {
    // Three lines of 0.33 at 5%: each line 0.0165 -> 0.02, sum 0.06. On the total (0.99) it would be 0.05.
    const r = computeOrderMoney({ lines: [line("a", 33), line("b", 33), line("c", 33)], discount: null, shippingMinor: 0, tax: { ...noTax, defaultRateBp: 500 } });
    expect(r.lines.map((l) => l.taxMinor)).toEqual([2, 2, 2]);
    expect(r.taxMinor).toBe(6);
    expect(r.totalMinor).toBe(105);
  });
  it("is charged on the discounted line amount; product rates win when overrides apply", () => {
    const tax = { ...noTax, defaultRateBp: 1800 };
    const lines = [line("a", 10_000, { rateOverrideBp: 500 }), line("b", 10_000)];
    const d = { type: "fixed" as const, value: 2000, appliesTo: "all" as const, productIds: [], categoryIds: [] };
    const r = computeOrderMoney({ lines, discount: d, shippingMinor: 0, tax });
    expect(r.lines.map((l) => [l.discountMinor, l.taxRateBp, l.taxMinor])).toEqual([
      [1000, 500, 450],
      [1000, 1800, 1620],
    ]);
    expect(r.totalMinor).toBe(20_000 - 2000 + 450 + 1620);
    const abroad = computeOrderMoney({ lines, discount: null, shippingMinor: 0, tax: { ...tax, useOverrides: false } });
    expect(abroad.lines.map((l) => l.taxRateBp)).toEqual([1800, 1800]);
  });
  it("taxes delivery only when the merchant says so, and never adds inclusive tax to the total", () => {
    const on = computeOrderMoney({ lines: [line("a", 1000)], discount: null, shippingMinor: 500, tax: { ...noTax, defaultRateBp: 1000 } });
    expect(on.shippingTax[0]!.amountMinor).toBe(50);
    expect(on.totalMinor).toBe(1000 + 500 + 100 + 50);
    const off = computeOrderMoney({ lines: [line("a", 1000)], discount: null, shippingMinor: 500, tax: { ...noTax, defaultRateBp: 1000, shippingTaxable: false } });
    expect(off.shippingTax).toEqual([]);
    const incl = computeOrderMoney({ lines: [line("a", 1100)], discount: null, shippingMinor: 0, tax: { ...noTax, defaultRateBp: 1000, inclusive: true } });
    expect(incl.taxMinor).toBe(100);
    expect(incl.totalMinor).toBe(1100);
  });
  it("groups components by label and rate for display", () => {
    expect(
      summarizeTax([
        { label: "SGST", ratePpm: 90_000, baseMinor: 1, amountMinor: 9 },
        { label: "CGST", ratePpm: 90_000, baseMinor: 1, amountMinor: 9 },
        { label: "CGST", ratePpm: 90_000, baseMinor: 1, amountMinor: 1 },
      ]),
    ).toEqual([
      { label: "CGST", ratePpm: 90_000, amountMinor: 10 },
      { label: "SGST", ratePpm: 90_000, amountMinor: 9 },
    ]);
  });
  it("the most specific regional rate wins", () => {
    const rates = [
      { country: "US", region: "", rateBp: 0 },
      { country: "US", region: "CA", rateBp: 725 },
    ] as never[];
    expect(matchTaxRate(rates, "us", "ca")).toMatchObject({ rateBp: 725 });
    expect(matchTaxRate(rates, "US", "NY")).toMatchObject({ rateBp: 0 });
    expect(matchTaxRate(rates, "GB", null)).toBeNull();
  });
});

describe("delivery zones (D-S1)", () => {
  const zone = (id: string, over: Record<string, unknown> = {}) => ({ id, countries: ["IN"], states: [] as string[], postalPrefixes: [] as string[], enabled: true, createdAt: new Date(2026, 0, Number(id.slice(1))), ...over });
  it("postal prefix beats state beats country; longer prefixes beat shorter", () => {
    const zones = [zone("z1"), zone("z2", { states: ["TN"] }), zone("z3", { postalPrefixes: ["600"] }), zone("z4", { postalPrefixes: ["6000"] })];
    expect(pickZone(zones, { country: "IN", stateCode: "TN", postalCode: "600 001" })?.id).toBe("z4");
    expect(pickZone(zones, { country: "IN", stateCode: "TN", postalCode: "601001" })?.id).toBe("z2");
    expect(pickZone(zones, { country: "IN", stateCode: "MH", postalCode: "411001" })?.id).toBe("z1");
    expect(pickZone(zones, { country: "US" })).toBeNull();
  });
  it("ties go to the zone created first; disabled zones never match", () => {
    expect(pickZone([zone("z2"), zone("z1")], { country: "IN" })?.id).toBe("z1");
    expect(zoneSpecificity(zone("z1", { enabled: false }), { country: "IN" })).toBe(0);
    expect(zoneSpecificity(zone("z1", { states: ["TN"] }), { country: "IN" })).toBe(0);
  });
  it("prices flat, free-over and weight rates; weight is never guessed", () => {
    const flat = { type: "flat", priceMinor: 4900, freeOverMinor: 50_000, weightTiers: [], enabled: true };
    expect(ratePrice(flat, { goodsMinor: 49_999, weightGrams: null })).toBe(4900);
    expect(ratePrice(flat, { goodsMinor: 50_000, weightGrams: null })).toBe(0);
    const weight = { type: "weight", priceMinor: 0, freeOverMinor: null, weightTiers: [{ uptoGrams: 1000, priceMinor: 80 }, { uptoGrams: 500, priceMinor: 40 }], enabled: true };
    expect(ratePrice(weight, { goodsMinor: 1, weightGrams: 500 })).toBe(40);
    expect(ratePrice(weight, { goodsMinor: 1, weightGrams: 501 })).toBe(80);
    expect(ratePrice(weight, { goodsMinor: 1, weightGrams: 1001 })).toBeNull();
    expect(ratePrice(weight, { goodsMinor: 1, weightGrams: null })).toBeNull();
    expect(ratePrice({ ...flat, enabled: false }, { goodsMinor: 1, weightGrams: null })).toBeNull();
  });
});

describe("refund value of returned units", () => {
  const l = { quantity: 3, lineTotalMinor: 1000, discountMinor: 100, taxMinor: 45 };
  it("includes the line's share of discount and of tax added on top", () => {
    expect(linePaidMinor(l, false)).toBe(945);
    expect(linePaidMinor(l, true)).toBe(900);
  });
  it("partial returns add up to exactly what was paid and never more", () => {
    const one = lineRefundMinor(l, false, 0, 1);
    const two = lineRefundMinor(l, false, 1, 1);
    const three = lineRefundMinor(l, false, 2, 1);
    expect(one + two + three).toBe(945);
    expect(lineRefundMinor(l, false, 0, 3)).toBe(945);
    expect(() => lineRefundMinor(l, false, 3, 1)).toThrow();
    expect(() => lineRefundMinor(l, false, 2, 5)).toThrow();
  });
});

describe("returns and invoices (pure rules)", () => {
  it("the return window opens at delivery and closes after the merchant's days", () => {
    const deliveredAt = new Date("2026-06-01T00:00:00Z");
    const o = { status: "delivered" as const, deliveredAt };
    expect(returnWindow(o, 7, new Date("2026-06-08T00:00:00Z")).open).toBe(true);
    expect(returnWindow(o, 7, new Date("2026-06-08T00:00:01Z"))).toMatchObject({ open: false });
    expect(returnWindow(o, null, deliveredAt)).toMatchObject({ open: false, until: null });
    expect(returnWindow({ status: "shipped", deliveredAt: null }, 7, deliveredAt).open).toBe(false);
  });
  it("the return state machine allows only the documented path", () => {
    expect(canTransition(returnTransitions, "requested", "approved")).toBe(true);
    expect(canTransition(returnTransitions, "requested", "rejected")).toBe(true);
    expect(canTransition(returnTransitions, "approved", "received")).toBe(true);
    expect(canTransition(returnTransitions, "received", "refunded")).toBe(true);
    expect(canTransition(returnTransitions, "received", "exchanged")).toBe(true);
    expect(canTransition(returnTransitions, "requested", "refunded")).toBe(false);
    expect(canTransition(returnTransitions, "approved", "refunded")).toBe(false);
    expect(canTransition(returnTransitions, "rejected", "approved")).toBe(false);
    expect(canTransition(returnTransitions, "refunded", "received")).toBe(false);
  });
  it('a document is a "tax invoice" only with a number and a seller tax id', () => {
    expect(invoiceKind(null, { taxId: "X" })).toBe("order_summary");
    expect(invoiceKind(5, { taxId: null })).toBe("invoice");
    expect(invoiceKind(5, null)).toBe("invoice");
    expect(invoiceKind(5, { taxId: "29ABCDE1234F1Z5" })).toBe("tax_invoice");
  });
});
