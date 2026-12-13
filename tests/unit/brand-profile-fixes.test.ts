import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkTextAgainstClaims, emptyBrandContent, looksLikeHtml } from "@/lib/brand-profile";
import { brandProfileInput, scrubContactDetails, stripPriceText } from "@/server/modules/brand-profile";

const valid = () => ({ ...emptyBrandContent(), brandName: "Aurora Goods" });
const check = (text: string, ...prohibitedClaims: string[]) => checkTextAgainstClaims(text, { prohibitedClaims, regulatedCategory: false });
const hits = (text: string, ...claims: string[]) => check(text, ...claims).prohibitedHits.length;

describe("B7 scrubContactDetails", () => {
  const gone = (s: string, leak: RegExp) => {
    const out = scrubContactDetails(s);
    expect(out, s).toContain("[contact removed]");
    expect(out, s).not.toMatch(leak);
  };
  it("removes fullwidth digits", () => gone("call ９８７６５４３２１０ now", /[0-9９]{5}/));
  it("removes Devanagari digits", () => gone("फोन ९८७६५४३२१० है", /[९८७६५४३२१०]{5}/));
  it("removes Tamil digits", () => gone("அழை ௯௮௭௬௫௪௩௨௧௦ இப்போது", /[௯௮௭௬௫௪௩௨௧௦]{5}/));
  it("removes emails with non-ASCII local parts", () => {
    gone("mail josé@example.com today", /example/);
    gone("mail 用户@example.com today", /example/);
    gone("mail राम@example.in today", /example/);
  });
  it("removes slash and dot separated phone numbers", () => {
    gone("98765/43210", /98765|43210/);
    gone("98765.43210", /98765|43210/);
    gone("+91 98765-43210", /98765|43210/);
  });
  it("does not erase ordinary short numbers or text", () => {
    expect(scrubContactDetails("Since 1998, 12 stores, 5/6 sizes, 100% cotton")).toBe("Since 1998, 12 stores, 5/6 sizes, 100% cotton");
  });
  it("stays fast on long digit-and-space input", () => {
    const t0 = Date.now();
    scrubContactDetails("1 ".repeat(5000) + "x");
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe("B8 checkTextAgainstClaims boundaries", () => {
  it("finds a Tamil claim inside an inflected word", () => {
    expect(hits("இந்த மருந்துக்கு பக்கவிளைவு இல்லை", "மருந்து")).toBe(1);
  });
  it("finds Hindi/Devanagari and other combining-mark scripts as a word prefix", () => {
    expect(hits("यह दवा के लिए है", "दवा")).toBe(1);
    expect(hits("यह दवाइयों के लिए है", "दवा")).toBe(1);
    expect(hits("ఈ మందుకు దుష్ప్రభావం లేదు", "మందు")).toBe(1);
  });
  it("but does not match mid-word for prefix scripts", () => {
    expect(hits("अदवा", "दवा")).toBe(0);
  });
  it("keeps whole-word matching for Latin and rejects a following combining mark", () => {
    expect(hits("a secure cure", "cure")).toBe(1);
    expect(hits("secure", "cure")).toBe(0);
    expect(hits("cures", "cure")).toBe(0);
    expect(hits("curé", "cure")).toBe(0);
    expect(hits("curé and cure.", "cure")).toBe(1);
  });
  it("applies boundaries only at word-character edges of the claim", () => {
    expect(hits("today#1 cure", "#1 cure")).toBe(1);
    expect(hits("buy 100% safe stuff", "100% safe")).toBe(1);
    expect(hits("x100% safe", "100% safe")).toBe(0);
    expect(hits("try it now!", "now!")).toBe(1);
  });
  it("treats zero-width and format characters as word breaks", () => {
    for (const z of ["​", "‌", "‍", "⁠", "﻿"]) {
      expect(hits(`miracle${z}cure`, "miracle cure"), JSON.stringify(z)).toBe(1);
    }
    expect(hits("miracle cure", "miracle​cure")).toBe(1);
  });
  it("matches CJK claims without word boundaries", () => {
    expect(hits("这是肺癌药", "癌")).toBe(1);
  });
  it("caps very large input, reports truncated, and stays fast", () => {
    const big = "a ".repeat(2_500_000);
    const t0 = Date.now();
    const r = check(big, "miracle cure", "aaaa");
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r.truncated).toBe(true);
    expect(check("short", "cure").truncated).toBe(false);
    const evil = "a".repeat(5_000_000);
    const t1 = Date.now();
    check(evil, "a".repeat(100) + "b");
    expect(Date.now() - t1).toBeLessThan(2000);
  });
});

describe("B9 approved vs prohibited conflicts", () => {
  const msg = (v: Record<string, unknown>) => {
    const r = brandProfileInput.safeParse({ ...valid(), ...v });
    return r.success ? null : r.error.issues.map((i) => i.message).join(" | ");
  };
  it("rejects an approved claim that contains a prohibited phrase and names the pair", () => {
    const m = msg({ approvedClaims: ["Miracle cure for all"], prohibitedClaims: ["miracle cure"] });
    expect(m).toContain("Miracle cure for all");
    expect(m).toContain("miracle cure");
  });
  it("rejects fullwidth look-alikes and zero-width tricks", () => {
    expect(msg({ approvedClaims: ["ｃｕｒｅ"], prohibitedClaims: ["cure"] })).not.toBeNull();
    expect(msg({ approvedClaims: ["miracle​cure"], prohibitedClaims: ["MIRACLE CURE"] })).not.toBeNull();
  });
  it("still allows unrelated claims and does not fire on partial words", () => {
    expect(msg({ approvedClaims: ["Secure checkout"], prohibitedClaims: ["cure"] })).toBeNull();
    expect(msg({ approvedClaims: ["Free returns"], prohibitedClaims: ["cure"] })).toBeNull();
  });
});

describe("B10 looksLikeHtml event handlers", () => {
  it("passes ordinary prose containing 'on...' words and equals signs", () => {
    for (const ok of ["Pay online = save 5%", "Shop online=easy", "Online orders = fast", "onboarding = simple", "once=twice", "Under 500 < 1000"]) {
      expect(looksLikeHtml(ok), ok).toBe(false);
      expect(brandProfileInput.safeParse({ ...valid(), description: ok }).success, ok).toBe(true);
    }
  });
  it("still rejects real injection", () => {
    for (const bad of ['x onclick="alert(1)"', "a onerror = 'x'", "<img src=x onerror=alert(1)>", "1 < 2 onload=alert(1)", '<a onmouseover="x">', "ONFOCUS = \"y\""]) {
      expect(looksLikeHtml(bad), bad).toBe(true);
    }
  });
});

describe("B11 single-character claims", () => {
  const ok = (c: string) => brandProfileInput.safeParse({ ...valid(), prohibitedClaims: [c] }).success;
  it("allows one Han, kana or Hangul grapheme (single letters of other scripts are no longer accepted: review-fixes-2)", () => {
    expect(ok("癌")).toBe(true);
    expect(ok("𠀀")).toBe(true); // astral CJK ideograph, UTF-16 length 2
    expect(ok("आ")).toBe(false);
    expect(ok("க")).toBe(false);
    expect(ok("கு")).toBe(false);
    expect(ok("கு".repeat(1) + "க")).toBe(true); // two graphemes are fine
  });
  it("keeps Latin letters, digits and symbols invalid and empty invalid", () => {
    for (const bad of ["a", "Z", "5", "#", "é", " ", ""]) expect(ok(bad), JSON.stringify(bad)).toBe(false);
    expect(ok("ab")).toBe(true);
  });
});

describe("review 12: price text in product text", () => {
  it("strips currency amounts and N% off", () => {
    const cases: [string, RegExp][] = [
      ["Silk saree ₹499 only", /499/],
      ["Silk saree Rs. 499 only", /499/],
      ["Rs 1,299.50 sale", /1,299/],
      ["Now $20.", /20/],
      ["€15 and £9", /15|£9/],
      ["50% off today", /50/],
      ["Flat 30 % OFF", /30/],
      ["499 INR deal", /499/],
      ["Only USD 12 now", /12/],
      ["Price ＄２０", /２０|20/],
    ];
    for (const [s, leak] of cases) expect(stripPriceText(s), s).not.toMatch(leak);
    expect(stripPriceText("Pure silk, 6 metres, 100% cotton")).toBe("Pure silk, 6 metres, 100% cotton");
  });
});

describe("review 11: version history is never edited by the app", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
    });
  it("no source file updates or deletes brand_profile_versions", () => {
    const offenders: string[] = [];
    for (const f of walk(join(process.cwd(), "src"))) {
      const src = readFileSync(f, "utf8");
      if (/\.(update|delete)\(\s*brandProfileVersions\b/.test(src)) offenders.push(f);
      if (/(update|delete\s+from)\s+"?brand_profile_versions"?/i.test(src)) offenders.push(f);
    }
    expect(offenders).toEqual([]);
  });
});
