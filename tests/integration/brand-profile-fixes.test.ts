import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/factory";
import { createNativeStore } from "@/server/modules/stores";
import { createProduct } from "@/server/modules/catalogue";
import { AI_CONTEXT_MAX_CHARS, buildAiBrandContext, upsertBrandProfile, type BrandProfileInput } from "@/server/modules/brand-profile";
import { emptyBrandContent } from "@/lib/brand-profile";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
const storeInput = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label: string) {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, storeInput);
  return { ctx, store };
}
const input = (over: Partial<BrandProfileInput> = {}): BrandProfileInput => ({ ...emptyBrandContent(), brandName: "Aurora Goods", voice: "friendly", ...over });

describe("B6 safety lines survive a maximum-size profile", () => {
  it("keeps 'Never say' and the regulated warning when everything else is at its limit", async () => {
    const { ctx, store } = await setup("b6");
    const claims = Array.from({ length: 29 }, (_, i) => `approved claim ${String(i).padStart(2, "0")} ${"x".repeat(100)}`);
    await upsertBrandProfile(
      db,
      ctx,
      store.id,
      input({
        description: "d".repeat(1000),
        targetAudience: "a".repeat(500),
        marketingObjectives: "g".repeat(500),
        toneNote: "t".repeat(300),
        visualStyle: "v".repeat(300),
        promotionalPreferences: "p".repeat(300),
        approvedClaims: claims,
        prohibitedClaims: ["miracle cure", "guaranteed results"],
        regulatedCategory: true,
      }),
    );
    for (let i = 0; i < 20; i++) await createProduct(db, ctx, store.id, { name: `Item ${i}`, description: "z".repeat(300), basePriceMinor: 100, status: "active" });
    const c = await buildAiBrandContext(db, ctx, store.id);
    expect(c.text).toContain("Never say: miracle cure; guaranteed results");
    expect(c.text).toContain("Regulated category");
    expect(c.text.length).toBeLessThanOrEqual(AI_CONTEXT_MAX_CHARS);
    expect(c.truncated).toBe(true);
    // Safety lines come before the long sections.
    expect(c.text.indexOf("Never say")).toBeLessThan(c.text.indexOf("About:"));
  });

  it("marks trimmed sections explicitly", async () => {
    const { ctx, store } = await setup("b6b");
    const claims = Array.from({ length: 30 }, (_, i) => `approved ${String(i).padStart(2, "0")} ${"y".repeat(100)}`);
    await upsertBrandProfile(db, ctx, store.id, input({ description: "d".repeat(1000), approvedClaims: claims, prohibitedClaims: Array.from({ length: 30 }, (_, i) => `bad ${String(i).padStart(2, "0")} ${"n".repeat(100)}`) }));
    const c = await buildAiBrandContext(db, ctx, store.id);
    expect(c.text).toContain("[trimmed]");
    for (const p of c.brand.prohibitedClaims) expect(c.text).toContain(p);
    expect(c.truncated).toBe(true);
  });
});

describe("B18 truncated reports the product limit", () => {
  it("is true when more than 20 active products exist, false when everything fit", async () => {
    const { ctx, store } = await setup("b18");
    for (let i = 0; i < 21; i++) await createProduct(db, ctx, store.id, { name: `Item ${String(i).padStart(2, "0")}`, description: "d", basePriceMinor: 100, status: "active" });
    const c = await buildAiBrandContext(db, ctx, store.id);
    expect(c.products).toHaveLength(20);
    expect(c.truncated).toBe(true);
    const few = await setup("b18b");
    await createProduct(db, few.ctx, few.store.id, { name: "Only", description: "d", basePriceMinor: 100, status: "active" });
    expect((await buildAiBrandContext(db, few.ctx, few.store.id)).truncated).toBe(false);
  });
});

describe("review 12: no price text in the AI context", () => {
  it("removes price-looking text from product name and description and fullwidth phone digits from brand text", async () => {
    const { ctx, store } = await setup("p12");
    await upsertBrandProfile(db, ctx, store.id, input({ description: "Call ９８７６５４３２１０ today" }));
    await createProduct(db, ctx, store.id, { name: "Saree ₹499 sale", description: "Now Rs. 499, 50% off, was $20", basePriceMinor: 100, status: "active" });
    const c = await buildAiBrandContext(db, ctx, store.id);
    expect(c.text).not.toMatch(/499|50%|\$20|9876543210|９８７６/);
    expect(c.text).toContain("Saree");
  });
});
