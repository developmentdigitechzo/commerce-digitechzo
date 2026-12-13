import { describe, expect, it } from "vitest";
import { freshDb } from "../helpers";
import { getPricingView, upsertPlatformPrice } from "@/server/modules/pricing";

const past = new Date("2026-01-01T00:00:00Z");
const now = new Date("2026-06-01T00:00:00Z");
const base = { planKey: "starter", planName: "Starter", billingPeriod: "month" as const };

describe("platform price book", () => {
  it("is empty by default: no invented prices", async () => {
    const db = await freshDb();
    const v = await getPricingView(db, "INR", { now });
    expect(v.prices).toEqual([]);
    expect(v.availableCurrencies).toEqual([]);
    expect(v.usedFallback).toBe(false);
  });

  it("shows only approved, already-effective prices in the visitor's own currency", async () => {
    const db = await freshDb();
    await upsertPlatformPrice(db, { ...base, currency: "INR", amountMinor: 100000, status: "approved", effectiveFrom: past, approvedBy: "founder" });
    await upsertPlatformPrice(db, { ...base, currency: "USD", amountMinor: 1500, status: "approved", effectiveFrom: past, approvedBy: "founder" });
    await upsertPlatformPrice(db, { ...base, currency: "GBP", amountMinor: 1200, status: "draft" });
    await upsertPlatformPrice(db, { ...base, currency: "EUR", amountMinor: 1400, status: "approved", effectiveFrom: new Date("2027-01-01"), approvedBy: "founder" });
    const inr = await getPricingView(db, "INR", { now });
    expect(inr.prices.map((p) => [p.currency, p.amountMinor])).toEqual([["INR", 100000]]);
    expect(inr.prices[0]?.display).toContain("1,000");
    expect(inr.usedFallback).toBe(false);
    expect(inr.availableCurrencies).toEqual(["INR", "USD"]);
  });

  it("falls back to a published currency, labelled, and never converts", async () => {
    const db = await freshDb();
    await upsertPlatformPrice(db, { ...base, currency: "USD", amountMinor: 1500, status: "approved", effectiveFrom: past, approvedBy: "founder" });
    const v = await getPricingView(db, "GBP", { now });
    expect(v).toMatchObject({ currency: "USD", requestedCurrency: "GBP", usedFallback: true });
    expect(v.prices[0]?.amountMinor).toBe(1500);
  });

  it("an upsert updates in place and a retired price disappears", async () => {
    const db = await freshDb();
    const p = { ...base, currency: "INR", status: "approved" as const, effectiveFrom: past, approvedBy: "founder" };
    await upsertPlatformPrice(db, { ...p, amountMinor: 100 });
    await upsertPlatformPrice(db, { ...p, amountMinor: 200 });
    expect((await getPricingView(db, "INR", { now })).prices).toHaveLength(1);
    expect((await getPricingView(db, "INR", { now })).prices[0]?.amountMinor).toBe(200);
    await upsertPlatformPrice(db, { ...p, amountMinor: 200, status: "retired" });
    expect((await getPricingView(db, "INR", { now })).prices).toHaveLength(0);
  });

  it("rejects bad input and approvals without an approver", async () => {
    const db = await freshDb();
    await expect(upsertPlatformPrice(db, { ...base, currency: "INR", amountMinor: -1, status: "draft" })).rejects.toThrow();
    await expect(upsertPlatformPrice(db, { ...base, currency: "INR", amountMinor: 1.5, status: "draft" })).rejects.toThrow();
    await expect(upsertPlatformPrice(db, { ...base, currency: "inr", amountMinor: 1, status: "draft" })).rejects.toThrow();
    await expect(upsertPlatformPrice(db, { ...base, currency: "INR", amountMinor: 1, status: "approved", effectiveFrom: past })).rejects.toThrow();
    await expect(upsertPlatformPrice(db, { ...base, planKey: "Bad Key", currency: "INR", amountMinor: 1, status: "draft" })).rejects.toThrow();
  });
});
