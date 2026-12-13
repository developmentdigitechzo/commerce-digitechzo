/** Regression tests for the second review + bug hunt of the domains / SEO / brand pass (RV2). */
import { describe, expect, it } from "vitest";
import { checkTextAgainstClaims, claimLengthOk, emptyBrandContent } from "@/lib/brand-profile";
import { domainHealth } from "@/lib/domain-health";
import { normalizeFromPath, normalizeToPath, toLocationPath } from "@/lib/redirect-rules";
import { brandProfileInput, scrubContactDetails } from "@/server/modules/brand-profile";
import { seoInput } from "@/server/modules/seo";
import { isExpiredClaim } from "@/server/modules/domains";
import { reverifyLimitFromEnv } from "@/server/worker/tick";

const DAY = 24 * 60 * 60 * 1000;

describe("RV2-01 expiry applies only to never-verified rows", () => {
  const now = new Date("2026-06-30T00:00:00Z");
  const old = new Date(now.getTime() - 30 * DAY);
  it("never verified and older than 14 days is expired", () => {
    expect(isExpiredClaim({ dnsStatus: "pending", createdAt: old, lastVerifiedAt: null }, now)).toBe(true);
  });
  it("a domain that was verified once is never expired, even when downgraded", () => {
    expect(isExpiredClaim({ dnsStatus: "pending", createdAt: old, lastVerifiedAt: new Date(now.getTime() - DAY) }, now)).toBe(false);
  });
  it("domainHealth ignores `expired` when the domain was verified once", () => {
    const h = domainHealth({ dnsStatus: "pending", sslStatus: "not_started", expired: true, lastVerifiedAt: new Date() });
    expect(h.label).toBe("Waiting for DNS");
    expect(domainHealth({ dnsStatus: "pending", sslStatus: "not_started", expired: true, lastVerifiedAt: null }).label).toBe("Expired, add again");
  });
});

describe("RV2-03 re-verification default", () => {
  it("is a small positive limit when unset, off only when explicitly 0", () => {
    expect(reverifyLimitFromEnv({})).toBe(20);
    expect(reverifyLimitFromEnv({ DOMAIN_REVERIFY_LIMIT: "" })).toBe(20);
    expect(reverifyLimitFromEnv({ DOMAIN_REVERIFY_LIMIT: "0" })).toBe(0);
    expect(reverifyLimitFromEnv({ DOMAIN_REVERIFY_LIMIT: "7" })).toBe(7);
    expect(reverifyLimitFromEnv({ DOMAIN_REVERIFY_LIMIT: "999" })).toBe(50);
  });
});

describe("RV2-04 redirect paths: one canonical form for Unicode and percent-encoded spellings", () => {
  const from = (p: string) => {
    const r = normalizeFromPath(p);
    return r.ok ? r.path : `ERR:${r.error}`;
  };
  it("raw Unicode and percent-encoded UTF-8 are the same path", () => {
    expect(from("/café")).toBe(from("/caf%C3%A9"));
    expect(from("/caf%c3%a9")).toBe(from("/caf%C3%A9"));
    expect(from("/साड़ी")).toBe(from("/%E0%A4%B8%E0%A4%BE%E0%A4%A1%E0%A4%BC%E0%A5%80"));
    expect(from("/café")).toBe(from("/caf%C3%A9")); // NFD input folds to NFC
    expect(from("/Café/")).toBe("/café");
  });
  it("keeps non-ASCII reserved escapes encoded and decodes unreserved ones", () => {
    expect(from("/a%2fb")).toBe("/a%2Fb");
    expect(from("/a%41")).toBe("/aa");
  });
  it("the target uses the same form", () => {
    const t = normalizeToPath("/shop?q=%C3%A9");
    expect(t).toEqual({ ok: true, path: "/shop?q=%C3%A9" });
    expect(normalizeToPath("/caf%C3%A9")).toEqual(normalizeToPath("/café"));
  });
  it("rejects malformed escapes and invalid UTF-8", () => {
    for (const bad of ["/%", "/%zz", "/a%2", "/%FF", "/%C3", "/%C3%28"]) expect(from(bad), bad).toMatch(/^ERR:/);
  });
  it("still refuses dot segments (also encoded), double slash, schemes, backslash and protected prefixes", () => {
    for (const bad of ["/%2e%2e/x", "/a/./b", "/a/../b", "//evil.example", "https://evil.example/x", "/a\\b", "/cart", "/checkout/x", "/%61pi/x", "/"]) {
      expect(from(bad), bad).toMatch(/^ERR:/);
    }
  });
  it("refuses hidden characters that appear only after decoding", () => {
    for (const bad of ["/a%E2%80%AEb", "/a%C2%A0b", "/a%E2%80%8Bb", "/a%C2%ADb"]) expect(from(bad), bad).toMatch(/^ERR:/);
  });
  it("Location paths are ASCII-safe", () => {
    expect(toLocationPath("/café?x=1")).toBe("/caf%C3%A9?x=1");
    expect(toLocationPath("/plain")).toBe("/plain");
  });
});

describe("RV2-05 contact scrubbing", () => {
  const scrubbed = (s: string) => scrubContactDetails(s).includes("[contact removed]");
  it("removes numbers with non-ASCII dashes, minus, middle dot and underscore", () => {
    for (const sep of ["‐", "‑", "‒", "–", "—", "―", "−", "·", "_"]) {
      const out = scrubContactDetails(`call 98765${sep}43210 now`);
      expect(out, JSON.stringify(sep)).toContain("[contact removed]");
      expect(out).not.toMatch(/98765|43210/);
    }
  });
  it("removes numbers glued to letters", () => {
    expect(scrubContactDetails("whatsapp9876543210")).not.toMatch(/9876543210/);
    expect(scrubContactDetails("9876543210abc")).not.toMatch(/9876543210/);
    expect(scrubContactDetails("tel:+919876543210x")).not.toMatch(/9876543210/);
  });
  it("leaves ordinary text alone", () => {
    for (const ok of ["100% cotton", "size 12", "Model X-200 and A1234", "Since 1998", "Order 123456", "5/6 sizes", "Pack of 3, 2024 collection"]) {
      expect(scrubbed(ok), ok).toBe(false);
      expect(scrubContactDetails(ok)).toBe(ok);
    }
  });
  it("is bounded and fast on hostile input", () => {
    const t0 = Date.now();
    const out = scrubContactDetails("1 ".repeat(50_000) + "x");
    scrubContactDetails("a".repeat(100_000) + "@");
    scrubContactDetails("1-".repeat(2000) + "z".repeat(5000));
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(out.length).toBeLessThanOrEqual(5000);
  });
  it("does not let text past the cap through unscrubbed", () => {
    expect(scrubContactDetails("x".repeat(6000) + " 9876543210")).not.toContain("9876543210");
  });
});

describe("RV2-06 lone surrogates are validation errors, not database errors", () => {
  const lone = "ab\ud800cd";
  const base = () => ({ ...emptyBrandContent(), brandName: "Aurora Goods" });
  it("brand text fields and claims", () => {
    for (const k of ["brandName", "description", "toneNote", "targetAudience", "visualStyle", "logoNote", "industry"] as const) {
      const r = brandProfileInput.safeParse({ ...base(), [k]: lone });
      expect(r.success, k).toBe(false);
    }
    expect(brandProfileInput.safeParse({ ...base(), approvedClaims: [lone] }).success).toBe(false);
    expect(brandProfileInput.safeParse({ ...base(), prohibitedClaims: [lone] }).success).toBe(false);
    expect(brandProfileInput.safeParse({ ...base(), brandName: "Emoji 😀 ok" }).success).toBe(true);
  });
  it("SEO text fields", () => {
    const seo = { entityType: "home" as const, metaTitle: "ok", metaDescription: "ok", robots: "index" as const, ogTitle: "ok", ogDescription: "ok" };
    expect(seoInput.safeParse(seo).success).toBe(true);
    for (const k of ["metaTitle", "metaDescription", "ogTitle", "ogDescription"] as const) expect(seoInput.safeParse({ ...seo, [k]: lone }).success, k).toBe(false);
  });
});

describe("RV2-07 claim checker evasions (warning-only, best effort)", () => {
  const hits = (text: string, ...claims: string[]) => checkTextAgainstClaims(text, { prohibitedClaims: claims, regulatedCategory: false }).prohibitedHits.length;
  it("Arabic, Persian, Urdu and Hebrew attached prefixes", () => {
    expect(hits("والعلاج الفوري", "علاج")).toBe(1);
    expect(hits("بدرمان قطعی", "درمان")).toBe(1);
    expect(hits("ובריפוי מלא", "ריפוי")).toBe(1);
    expect(hits("اور علاج", "علاج")).toBe(1);
  });
  it("Cyrillic and Greek lookalikes", () => {
    expect(hits("a mіracle cure", "miracle cure")).toBe(1); // Cyrillic і
    expect(hits("guaranteеd results", "guaranteed")).toBe(1); // Cyrillic е
    expect(hits("mιracle cure", "miracle cure")).toBe(1); // Greek ι
    expect(hits("сure all", "cure")).toBe(1); // Cyrillic с
  });
  it("invisible joiners: CGJ, variation selectors, Hangul filler, tag characters", () => {
    expect(hits("miracle͏ cure", "miracle cure")).toBe(1);
    expect(hits("miracle️ cure", "miracle cure")).toBe(1);
    expect(hits("miracleㅤcure", "miracle cure")).toBe(1);
    expect(hits("miracle\u{E0041}\u{E0042} cure", "miracle cure")).toBe(1);
    expect(hits("guaran͏teed", "guaranteed")).toBe(1);
    expect(hits("guaran️teed", "guaranteed")).toBe(1);
    expect(hits("guaran\u{E0041}teed", "guaranteed")).toBe(1);
  });
  it("hyphen and underscore between words", () => {
    expect(hits("a miracle-cure", "miracle cure")).toBe(1);
    expect(hits("a miracle_cure", "miracle cure")).toBe(1);
    expect(hits("a miracle‑cure", "miracle cure")).toBe(1);
    expect(hits("miracle cure", "miracle-cure")).toBe(1);
  });
  it("does not start matching inside words, and stays linear", () => {
    expect(hits("secure", "cure")).toBe(0);
    expect(hits("a secure shop", "cure")).toBe(0);
    const t0 = Date.now();
    checkTextAgainstClaims("miracle ".repeat(25_000), { prohibitedClaims: ["miracle cure", "zzz"], regulatedCategory: false });
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

describe("RV2-08 single-grapheme claims", () => {
  it("only Han, Hiragana, Katakana and Hangul", () => {
    for (const ok of ["癌", "𠀀", "あ", "ア", "한"]) expect(claimLengthOk(ok), ok).toBe(true);
    for (const bad of ["क", "க", "ع", "א", "я", "α", "a", "5", "#", ""]) expect(claimLengthOk(bad), bad).toBe(false);
  });
});

describe("RV2-09 SEO invisible characters", () => {
  const seo = { entityType: "home" as const, metaTitle: "ok", metaDescription: "ok", robots: "index" as const, ogTitle: "ok", ogDescription: "ok" };
  it("rejects U+2061-2064, U+180E, U+3164, U+00AD and keeps ZWJ/ZWNJ for Indic and Persian text", () => {
    for (const ch of ["⁡", "⁢", "⁣", "⁤", "᠎", "ㅤ", "­"]) {
      expect(seoInput.safeParse({ ...seo, metaTitle: `a${ch}b` }).success, JSON.stringify(ch)).toBe(false);
    }
    expect(seoInput.safeParse({ ...seo, metaTitle: "क्‍ष می‌خواهم" }).success).toBe(true);
  });
});
