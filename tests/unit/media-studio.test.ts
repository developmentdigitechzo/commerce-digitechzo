import { describe, expect, it } from "vitest";
import sharp, { type Sharp } from "sharp";
import { MAX_UPLOAD_BYTES, normaliseImage, sniffImage } from "@/server/media/image";
import { assertStorageKey, storageKey } from "@/server/media/storage";
import { imageHeaders } from "@/server/media/http";
import { can } from "@/server/tenancy/permissions";
import { AI_ADDONS, addOnState, resolveIndustryAi, otherIndustryAddOns, validateIndustryAiRegistry } from "@/server/modules/industry-ai";
import { buildSizeGuideDraft, buildTemplateDraft, guardCopy, parseAiCopy, type CopyContext } from "@/server/modules/product-copy";
import { assertSafeBaseUrl, imageProviderFor } from "@/server/studio/http";
import { LOCAL_DIRECTIONS, localStudioProvider } from "@/server/studio/local";
import { resolveTenantAiProvider, setTenantAiProviderResolver } from "@/server/ai/tenant-provider";
import type { Db } from "@/server/db/factory";

const jpeg = (w: number, h: number, extra: (s: Sharp) => Sharp = (s) => s) =>
  extra(sharp({ create: { width: w, height: h, channels: 3, background: { r: 180, g: 60, b: 40 } } })).jpeg().toBuffer();

describe("upload validation by content", () => {
  it("recognises jpeg, png and webp by their first bytes and nothing else", async () => {
    expect(sniffImage(await jpeg(80, 80))).toBe("jpeg");
    expect(sniffImage(await sharp(await jpeg(80, 80)).png().toBuffer())).toBe("png");
    expect(sniffImage(await sharp(await jpeg(80, 80)).webp().toBuffer())).toBe("webp");
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(sniffImage(Buffer.from("GIF89a................"))).toBeNull();
    expect(sniffImage(Buffer.from("<!doctype html><html></html>"))).toBeNull();
    expect(sniffImage(new Uint8Array(4))).toBeNull();
  });
  it("rejects SVG, truncated files, oversize files and tiny images", async () => {
    await expect(normaliseImage(Buffer.from("<svg></svg>"))).rejects.toMatchObject({ code: "validation" });
    await expect(normaliseImage((await jpeg(200, 200)).subarray(0, 40))).rejects.toMatchObject({ code: "validation" });
    await expect(normaliseImage(Buffer.concat([await jpeg(100, 100), Buffer.alloc(MAX_UPLOAD_BYTES)]))).rejects.toMatchObject({ code: "validation" });
    await expect(normaliseImage(await jpeg(20, 20))).rejects.toMatchObject({ code: "validation" });
  });
  it("rejects a file whose header says one format and whose content is another", async () => {
    const png = await sharp(await jpeg(100, 100)).png().toBuffer();
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), png]);
    await expect(normaliseImage(fake)).rejects.toMatchObject({ code: "validation" });
  });
  it("rejects a decompression bomb by pixel count", async () => {
    // 7000 x 6000 = 42 MP of one colour compresses to a small file.
    const bomb = await sharp({ create: { width: 7000, height: 6000, channels: 3, background: "#fff" } }).png({ compressionLevel: 9 }).toBuffer();
    expect(bomb.length).toBeLessThan(MAX_UPLOAD_BYTES);
    await expect(normaliseImage(bomb)).rejects.toMatchObject({ code: "validation" });
  }, 30_000);
});

describe("renditions", () => {
  it("makes bounded webp renditions and never enlarges", async () => {
    const big = await normaliseImage(await jpeg(2400, 1800));
    expect(big.renditions.map((r) => r.label)).toEqual([1600, 800, 320]);
    for (const r of big.renditions) {
      expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(r.label);
      expect(sniffImage(r.bytes)).toBe("webp");
    }
    expect(big.renditions[0]).toMatchObject({ width: 1600, height: 1200 });
    const small = await normaliseImage(await jpeg(500, 400));
    expect(Math.max(...small.renditions.map((r) => r.width))).toBeLessThanOrEqual(500);
  });
  it("strips EXIF (location, device) and turns the photo upright", async () => {
    const input = await jpeg(400, 200, (s) => s.withExif({ IFD0: { Make: "SecretPhone", Copyright: "private" }, IFD3: { GPSLatitudeRef: "N" } }).withMetadata({ orientation: 6 }));
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const out = await normaliseImage(input);
    const first = out.renditions[0]!;
    const meta = await sharp(first.bytes).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(first.bytes.includes(Buffer.from("SecretPhone"))).toBe(false);
    // orientation 6 = rotated 90 degrees: the stored image is portrait.
    expect(first.height).toBeGreaterThan(first.width);
  });
});

describe("storage keys and response headers", () => {
  const u = "11111111-1111-4111-8111-111111111111";
  it("accepts only generated keys (no traversal, no file names from the client)", () => {
    expect(() => assertStorageKey(storageKey(u, u, u, 800))).not.toThrow();
    for (const bad of [`../${u}/${u}/800.webp`, `${u}/${u}/${u}/800.svg`, `${u}/${u}/${u}/999.webp`, `${u}/${u}/../800.webp`, `/etc/passwd`, `${u}/${u}/${u}/800.webp/..`]) {
      expect(() => assertStorageKey(bad), bad).toThrow();
    }
  });
  it("serves a fixed type with nosniff and a safe disposition", () => {
    const h = new Headers(imageHeaders('"abc"', "public, max-age=31536000, immutable"));
    expect(h.get("content-type")).toBe("image/webp");
    expect(h.get("x-content-type-options")).toBe("nosniff");
    expect(h.get("content-disposition")).toBe('inline; filename="image.webp"');
    expect(h.get("etag")).toBe('"abc"');
  });
});

describe("local studio provider", () => {
  it("returns five real, different, deterministic enhancements", async () => {
    expect(LOCAL_DIRECTIONS).toHaveLength(5);
    const src = await sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 200, g: 190, b: 170 } } })
      .composite([{ input: await jpeg(300, 300), left: 320, top: 150 }])
      .webp()
      .toBuffer();
    const signal = new AbortController().signal;
    const run = (d: (typeof LOCAL_DIRECTIONS)[number]) => localStudioProvider.generate({ source: { bytes: src, mime: "image/webp" }, direction: d, signal });
    const outs = await Promise.all(LOCAL_DIRECTIONS.map(run));
    const hashes = new Set(outs.map((o) => o.image.toString("base64")));
    expect(hashes.size).toBe(5);
    const metas = await Promise.all(outs.map((o) => sharp(o.image).metadata()));
    const square = metas[LOCAL_DIRECTIONS.findIndex((d) => d.key === "local_square")]!;
    expect(square.width).toBe(square.height);
    const portrait = metas[LOCAL_DIRECTIONS.findIndex((d) => d.key === "local_portrait")]!;
    expect(portrait.width! / portrait.height!).toBeCloseTo(0.8, 1);
    expect((await run(LOCAL_DIRECTIONS[0]!)).image.equals(outs[0]!.image)).toBe(true);
    expect(localStudioProvider.kind).toBe("local");
    expect(outs[0]!.model).toBeNull();
  });
});

describe("AI provider resolution", () => {
  it("is not configured by default, and a failing resolver never falls back to another key", async () => {
    const db = {} as Db;
    expect(await resolveTenantAiProvider(db, { tenantId: "t" }, "image")).toEqual({ configured: false, reason: "not_configured" });
    setTenantAiProviderResolver(async () => {
      throw new Error("settings unreadable");
    });
    expect(await resolveTenantAiProvider(db, { tenantId: "t" }, "text")).toEqual({ configured: false, reason: "not_configured" });
    setTenantAiProviderResolver(null);
  });
  it("picks the adapter by kind and refuses unsafe base URLs", () => {
    expect(imageProviderFor({ configured: true, source: "tenant", kind: "gemini", apiKey: "k", model: "m" }).id).toBe("gemini-image");
    expect(imageProviderFor({ configured: true, source: "tenant", kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "https://api.example.test/v1" }).id).toBe("openai-compatible-images");
    expect(() => imageProviderFor({ configured: true, source: "tenant", kind: "openai-compatible", apiKey: "k", model: "m" })).toThrow();
    expect(() => assertSafeBaseUrl("http://api.example.test/v1")).toThrow();
    expect(() => assertSafeBaseUrl("https://user:pw@api.example.test")).toThrow();
    expect(() => assertSafeBaseUrl("file:///etc/passwd")).toThrow();
  });
});

describe("industry AI registry", () => {
  it("is internally valid", () => expect(validateIndustryAiRegistry()).toEqual([]));
  it("switches apparel add-ons on for an apparel store only", () => {
    const base = resolveIndustryAi(["base"]).addOns.map((a) => a.key);
    const apparel = resolveIndustryAi(["base", "variant-led-retail", "apparel-fashion"]);
    expect(base).toContain("product_studio");
    expect(base).not.toContain("apparel_virtual_try_on");
    expect(apparel.addOns.map((a) => a.key)).toEqual(expect.arrayContaining(["product_studio", "apparel_size_guide", "apparel_virtual_try_on"]));
    expect(apparel.copyAttributes.map((a) => a.key)).toEqual(expect.arrayContaining(["fabric", "fit", "occasion", "care"]));
    expect(apparel.studioDirections.length).toBeGreaterThan(resolveIndustryAi(["base"]).studioDirections.length);
  });
  it("keeps the health finder planned, gated by compliance review, and never resolvable for a store", () => {
    const health = AI_ADDONS.find((a) => a.key === "health_guided_product_finder")!;
    expect(health).toMatchObject({ status: "planned", requiresComplianceReview: true });
    expect(addOnState(health, { text: true, image: true })).toBe("planned");
    expect(resolveIndustryAi(["base", "health-wellness"]).addOns.map((a) => a.key)).not.toContain(health.key);
    expect(otherIndustryAddOns(["base"]).map((o) => o.addOn.key)).toContain(health.key);
  });
  it("reports truthful states", () => {
    const tryOn = AI_ADDONS.find((a) => a.key === "apparel_virtual_try_on")!;
    const studio = AI_ADDONS.find((a) => a.key === "product_studio")!;
    expect(addOnState(tryOn, { text: true, image: false })).toBe("needs_ai_key");
    expect(addOnState(tryOn, { text: false, image: true })).toBe("available");
    expect(addOnState(studio, { text: false, image: false })).toBe("available");
  });
});

describe("product copy drafts", () => {
  const apparel = resolveIndustryAi(["base", "apparel-fashion"]);
  const cx = {
    storeName: "Aurora Goods",
    attributeDefs: apparel.copyAttributes,
    copyRules: apparel.copyRules,
    categories: [{ id: "c1", name: "Kurtas" }],
    brand: { brandName: "", voice: null, toneNote: "", targetAudience: "", contentLanguage: "en", approvedClaims: [], prohibitedClaims: ["best in India"], regulatedCategory: false },
  } satisfies CopyContext as CopyContext;

  it("template draft uses only entered facts and asks for the rest", () => {
    const d = buildTemplateDraft({ name: "Blue block-print kurta", productType: "Kurta", facts: ["Side pockets"], attributes: { fit: "Relaxed" } }, cx);
    expect(d).toMatchObject({ source: "template", label: "Template draft" });
    expect(d.title).toContain("Blue block-print kurta");
    expect(`${d.description} ${d.features.join(" ")}`).toContain("Side pockets");
    const text = [d.title, d.description, ...d.features, d.metaTitle, d.metaDescription, d.altText, ...d.attributes.map((a) => a.value)].join(" ").toLowerCase();
    for (const invented of ["cotton", "100%", "organic", "certified", "machine wash"]) expect(text.includes(invented), invented).toBe(false);
    expect(d.attributes.find((a) => a.key === "fabric")).toMatchObject({ status: "needs_answer", value: "" });
    expect(d.attributes.find((a) => a.key === "fit")).toMatchObject({ status: "confirmed", value: "Relaxed" });
    expect(d.questions.length).toBeGreaterThan(0);
    expect(d.metaTitle.length).toBeLessThanOrEqual(70);
    expect(d.metaDescription.length).toBeLessThanOrEqual(170);
    expect(d.suggestedCategory).toEqual({ id: "c1", name: "Kurtas" });
  });
  it("flags prohibited claims and risky claims the merchant never stated", () => {
    const facts = { name: "Kurta", productType: "Kurta", facts: [], attributes: {} };
    const g = guardCopy("The best in India. 100% organic cotton that cures skin rashes.", facts, cx.brand);
    expect(g.requiresHumanReview).toBe(true);
    expect(g.warnings.join(" ").toLowerCase()).toContain("best in india");
    expect(g.warnings.length).toBeGreaterThanOrEqual(2);
    expect(guardCopy("A relaxed kurta with side pockets.", facts, cx.brand)).toEqual({ warnings: [], requiresHumanReview: false });
    // The same word is fine when the merchant stated it as a fact.
    const stated = guardCopy("Made from organic cotton.", { ...facts, facts: ["Organic cotton"] }, cx.brand);
    expect(stated.warnings.join(" ").toLowerCase()).not.toContain("organic");
  });
  it("drops attribute values an AI reply invents and rejects malformed replies", () => {
    const facts = { name: "Blue kurta", productType: "Kurta", facts: [], attributes: { fit: "Relaxed" } };
    const reply = JSON.stringify({ title: "Blue kurta", description: "A relaxed blue kurta.", features: ["Relaxed fit"], metaTitle: "Blue kurta", metaDescription: "A relaxed blue kurta.", altText: "Blue kurta", attributes: { fabric: "100% cotton", fit: "Slim" } });
    const d = parseAiCopy(reply, facts, cx)!;
    expect(d.label).toBe("AI draft");
    expect(d.attributes.find((a) => a.key === "fabric")).toMatchObject({ status: "needs_answer", value: "" });
    expect(d.attributes.find((a) => a.key === "fit")!.value).toBe("Relaxed");
    expect(parseAiCopy("not json", facts, cx)).toBeNull();
    expect(parseAiCopy(JSON.stringify({ title: "" }), facts, cx)).toBeNull();
  });
  it("size guide keeps the merchant's numbers exactly and lists gaps", () => {
    const { guide, missing } = buildSizeGuideDraft({ unit: "cm", measures: ["Chest", "Length"], rows: [{ size: "M", values: ["96", ""] }, { size: "L", values: ["100-104", "72.5"] }] });
    expect(guide.rows).toEqual([{ size: "M", values: ["96", ""] }, { size: "L", values: ["100-104", "72.5"] }]);
    expect(missing).toEqual(["M Length"]);
    expect(() => buildSizeGuideDraft({ unit: "cm", measures: ["Chest"], rows: [{ size: "M", values: ["about 96"] }] })).toThrow();
  });
});

describe("permission matrix: media and studio", () => {
  it("grants photo and studio rights to owner, admin and manager only", () => {
    for (const a of ["media.manage", "creative.use"] as const) {
      expect(can("owner", a)).toBe(true);
      expect(can("admin", a)).toBe(true);
      expect(can("manager", a)).toBe(true);
      expect(can("staff", a)).toBe(false);
      expect(can("analyst", a)).toBe(false);
    }
  });
});
