import { describe, expect, it } from "vitest";
import {
  brandProfileCompleteness,
  checkTextAgainstClaims,
  emptyBrandContent,
  isHexColour,
  looksLikeHtml,
  normalizeHexColour,
} from "@/lib/brand-profile";
import { brandProfileInput, scrubContactDetails } from "@/server/modules/brand-profile";
import { actions, can } from "@/server/tenancy/permissions";

const valid = () => ({ ...emptyBrandContent(), brandName: "Aurora Goods" });

describe("brand colour validation", () => {
  it("accepts only #rrggbb and lower-cases it", () => {
    expect(isHexColour("#1A2b3C")).toBe(true);
    expect(normalizeHexColour(" #1A2B3C ")).toBe("#1a2b3c");
    for (const bad of ["#fff", "1a2b3c", "#1a2b3g", "#1a2b3c4d", "red", "", "#12345", "javascript:1"]) expect(normalizeHexColour(bad)).toBeNull();
  });
  it("rejects a bad colour and more than 6 colours, dedupes repeats", () => {
    expect(brandProfileInput.safeParse({ ...valid(), brandColours: ["#zzzzzz"] }).success).toBe(false);
    const seven = ["#000001", "#000002", "#000003", "#000004", "#000005", "#000006", "#000007"];
    expect(brandProfileInput.safeParse({ ...valid(), brandColours: seven }).success).toBe(false);
    const r = brandProfileInput.parse({ ...valid(), brandColours: ["#ABCDEF", "#abcdef"] });
    expect(r.brandColours).toEqual(["#abcdef"]);
  });
});

describe("claim and text validation", () => {
  it("normalizes, dedupes case-insensitively and caps claim lists at 30", () => {
    const r = brandProfileInput.parse({ ...valid(), approvedClaims: ["Free   returns", "free returns", "Handmade"] });
    expect(r.approvedClaims).toEqual(["Free returns", "Handmade"]);
    const many = Array.from({ length: 31 }, (_, i) => `claim number ${i}`);
    expect(brandProfileInput.safeParse({ ...valid(), prohibitedClaims: many }).success).toBe(false);
  });
  it("rejects too-short or too-long claims and claims both approved and prohibited", () => {
    expect(brandProfileInput.safeParse({ ...valid(), approvedClaims: ["a"] }).success).toBe(false);
    expect(brandProfileInput.safeParse({ ...valid(), approvedClaims: ["x".repeat(121)] }).success).toBe(false);
    expect(brandProfileInput.safeParse({ ...valid(), approvedClaims: ["Cures"], prohibitedClaims: ["cures"] }).success).toBe(false);
  });
  it("rejects control characters in every free-text field", () => {
    for (const f of ["brandName", "description", "toneNote", "targetAudience", "marketingObjectives", "visualStyle", "promotionalPreferences", "logoNote"]) {
      expect(brandProfileInput.safeParse({ ...valid(), [f]: "bad\u0000text" }).success, f).toBe(false);
      expect(brandProfileInput.safeParse({ ...valid(), [f]: "bad\u001btext" }).success, f).toBe(false);
    }
    expect(brandProfileInput.safeParse({ ...valid(), approvedClaims: ["bad\u0000claim"] }).success).toBe(false);
    // Newlines are fine in multi-line fields but not in a single-line name.
    expect(brandProfileInput.safeParse({ ...valid(), description: "line one\nline two" }).success).toBe(true);
    expect(brandProfileInput.safeParse({ ...valid(), brandName: "two\nlines" }).success).toBe(false);
  });
  it("rejects HTML and script content but allows plain comparison signs", () => {
    for (const bad of ["<script>alert(1)</script>", "<b>bold</b>", "hi <img src=x onerror=alert(1)>", "javascript:alert(1)", "&#60;script&#62;"]) {
      expect(looksLikeHtml(bad), bad).toBe(true);
      expect(brandProfileInput.safeParse({ ...valid(), description: bad }).success, bad).toBe(false);
    }
    expect(brandProfileInput.safeParse({ ...valid(), description: "Under 500 < 1000 and tea & coffee" }).success).toBe(true);
  });
  it("enforces length limits and the voice and language lists", () => {
    expect(brandProfileInput.safeParse({ ...valid(), description: "x".repeat(1001) }).success).toBe(false);
    expect(brandProfileInput.safeParse({ ...valid(), toneNote: "x".repeat(301) }).success).toBe(false);
    expect(brandProfileInput.safeParse({ ...valid(), targetAudience: "x".repeat(501) }).success).toBe(false);
    expect(brandProfileInput.safeParse({ ...valid(), voice: "aggressive" }).success).toBe(false);
    expect(brandProfileInput.safeParse({ ...valid(), voice: "luxury", contentLanguage: "ta" }).success).toBe(true);
    expect(brandProfileInput.safeParse({ ...valid(), contentLanguage: "xx" }).success).toBe(false);
    expect(brandProfileInput.parse({ ...valid(), voice: "" }).voice).toBeNull();
  });
});

describe("brandProfileCompleteness", () => {
  it("is 0% for an empty profile and lists plain-language gaps", () => {
    const c = brandProfileCompleteness(emptyBrandContent());
    expect(c.percent).toBe(0);
    expect(c.filled).toBe(0);
    expect(c.missing).toContain("Brand name");
    expect(c.missing).toContain("Brand colours");
  });
  it("only counts filled fields; whitespace does not count", () => {
    const p = { ...emptyBrandContent(), brandName: "A", description: "   ", voice: "friendly" as const, brandColours: ["#000000"] };
    const c = brandProfileCompleteness(p);
    expect(c.filled).toBe(3);
    expect(c.percent).toBe(Math.round((3 / c.total) * 100));
    expect(c.missing).toContain("What your business sells");
  });
  it("reaches 100% with every field filled", () => {
    const c = brandProfileCompleteness({
      ...emptyBrandContent(),
      brandName: "A",
      description: "d",
      industry: "i",
      voice: "simple",
      targetAudience: "t",
      marketingObjectives: "m",
      brandColours: ["#000000"],
      visualStyle: "v",
      approvedClaims: ["Free returns"],
    });
    expect(c.percent).toBe(100);
    expect(c.missing).toEqual([]);
  });
});

describe("checkTextAgainstClaims", () => {
  const profile = { prohibitedClaims: ["guaranteed results", "cure", "100% safe"], regulatedCategory: false };
  it("flags whole phrases case-insensitively with flexible whitespace", () => {
    const r = checkTextAgainstClaims("Get GUARANTEED   Results today. It can CURE colds!", profile);
    expect(r.prohibitedHits.map((h) => h.phrase).sort()).toEqual(["cure", "guaranteed results"]);
    expect(r.requiresHumanReview).toBe(true);
  });
  it("does not match inside longer words", () => {
    const r = checkTextAgainstClaims("A secure checkout and an accurate size guide, curated picks", profile);
    expect(r.prohibitedHits).toEqual([]);
    expect(r.requiresHumanReview).toBe(false);
  });
  it("handles regex characters in phrases and counts repeats", () => {
    const r = checkTextAgainstClaims("100% safe. Truly 100% safe!", profile);
    expect(r.prohibitedHits).toEqual([{ phrase: "100% safe", count: 2 }]);
  });
  it("sees through zero-width characters", () => {
    expect(checkTextAgainstClaims("guaran​teed results", profile).prohibitedHits).toHaveLength(1);
  });
  it("always requires human review for regulated categories, even with clean text or no claims", () => {
    expect(checkTextAgainstClaims("Lovely cotton kurta", { prohibitedClaims: [], regulatedCategory: true }).requiresHumanReview).toBe(true);
    const r = checkTextAgainstClaims("", { ...profile, regulatedCategory: true });
    expect(r.requiresHumanReview).toBe(true);
    expect(r.reasons.join(" ")).toMatch(/regulated/i);
  });
  it("works for Tamil text", () => {
    const r = checkTextAgainstClaims("இது உறுதியான பலன் தரும்", { prohibitedClaims: ["உறுதியான பலன்"], regulatedCategory: false });
    expect(r.prohibitedHits).toHaveLength(1);
  });
});

describe("scrubContactDetails", () => {
  it("removes emails and phone numbers but keeps normal numbers", () => {
    const out = scrubContactDetails("Mail a.b@shop.example or call +91 98765 43210. Size 42, pack of 3.");
    expect(out).not.toContain("@");
    expect(out).not.toContain("98765");
    expect(out).toContain("Size 42, pack of 3");
  });
});

describe("brand permissions", () => {
  it("defines brand.read and brand.manage", () => {
    expect(actions).toContain("brand.read");
    expect(actions).toContain("brand.manage");
  });
  it("owner/admin/manager read and manage; staff/analyst read only", () => {
    for (const r of ["owner", "admin", "manager"] as const) {
      expect(can(r, "brand.read")).toBe(true);
      expect(can(r, "brand.manage")).toBe(true);
    }
    for (const r of ["staff", "analyst"] as const) {
      expect(can(r, "brand.read")).toBe(true);
      expect(can(r, "brand.manage")).toBe(false);
    }
  });
});
