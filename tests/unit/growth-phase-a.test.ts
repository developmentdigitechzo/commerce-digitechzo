import { describe, expect, it } from "vitest";
import { validateHostname, wwwSibling } from "@/lib/hostname";
import { domainHealth, domainStatusMeta, SSL_NOT_VERIFIED_COPY } from "@/lib/domain-health";
import { DNS_STATUSES, SSL_STATUSES } from "@/server/db/schema-domains";
import { buildSeoPreview, displayUrlOf, truncateText, TITLE_DISPLAY_MAX, DESCRIPTION_DISPLAY_MAX } from "@/lib/seo-preview";
import { checkRedirectGraph, normalizeFromPath, normalizeToPath, MAX_REDIRECTS_PER_STORE } from "@/lib/redirect-rules";
import { decideStorefrontRoute, type RoutingConfig } from "@/lib/storefront-routing";
import { renderRobotsTxt, renderSitemapXml } from "@/server/modules/seo";
import { actions, can } from "@/server/tenancy/permissions";

describe("hostname validation", () => {
  const rules = { rootDomain: "shops.example.net:3000", appHost: "app.example.net" };
  it("accepts and lowercases normal domains", () => {
    expect(validateHostname("Shop.Example.COM", rules)).toEqual({ ok: true, hostname: "shop.example.com" });
    expect(validateHostname("example.in.", rules)).toEqual({ ok: true, hostname: "example.in" });
    expect(validateHostname("my-shop.co.uk", rules)).toMatchObject({ ok: true });
  });
  it.each([
    ["", "empty"],
    ["localhost", "localhost"],
    ["shop.localhost", "localhost tld"],
    ["127.0.0.1", "ipv4"],
    ["192.168.1.10", "private ip"],
    ["[::1]", "ipv6 literal"],
    ["::1", "ipv6"],
    ["https://shop.example.com", "scheme"],
    ["shop.example.com/path", "path"],
    ["shop.example.com:8080", "port"],
    ["user@shop.example.com", "userinfo"],
    ["shop example.com", "space"],
    ["-bad.example.com", "leading hyphen"],
    ["bad-.example.com", "trailing hyphen"],
    ["a..example.com", "empty label"],
    ["example", "single label"],
    ["shop.example.123", "numeric tld"],
    ["shop.internal", "internal tld"],
    ["foo.test", "test tld"],
    ["ab--cd.example.com", "reserved double hyphen"],
    ["shops.example.net", "platform root"],
    ["store.shops.example.net", "platform subdomain"],
    ["app.example.net", "app host"],
    [`${"a".repeat(64)}.example.com`, "label too long"],
    [`${"a.".repeat(130)}com`, "too long"],
  ])("rejects %s (%s)", (value) => {
    expect(validateHostname(value, rules).ok).toBe(false);
  });
  it("rejects broken punycode and mixed-alphabet look-alikes, accepts valid punycode", () => {
    expect(validateHostname("xn--.example.com", rules).ok).toBe(false);
    // "аpple" with a Cyrillic а mixes alphabets with Latin letters.
    const mixed = new URL("http://аpple.example.com").hostname;
    expect(mixed.startsWith("xn--")).toBe(true);
    expect(validateHostname(mixed, rules).ok).toBe(false);
    expect(validateHostname("аpple.example.com", rules).ok).toBe(false);
    // A pure single-script international name is accepted in punycode form.
    const ok = validateHostname("münchen.example.com", rules);
    expect(ok).toEqual({ ok: true, hostname: "xn--mnchen-3ya.example.com" });
  });
  it("www sibling", () => {
    expect(wwwSibling("example.com")).toBe("www.example.com");
    expect(wwwSibling("www.example.com")).toBe("example.com");
  });
});

describe("domainHealth: every dns x ssl combination", () => {
  const expected: Record<string, { label: string; tone: string }> = {};
  for (const dns of DNS_STATUSES) {
    for (const ssl of SSL_STATUSES) {
      it(`${dns} + ${ssl}`, () => {
        const h = domainHealth({ dnsStatus: dns, sslStatus: ssl });
        expect(h.label).toBeTruthy();
        expect(h.nextStep.length).toBeGreaterThan(10);
        expected[`${dns}/${ssl}`] = h;
        // "Live" and success are reserved for DNS verified AND SSL active.
        const isLive = dns === "verified" && ssl === "active";
        expect(h.label === "Live").toBe(isLive);
        expect(h.tone === "success").toBe(isLive);
        expect(domainStatusMeta({ dnsStatus: dns, sslStatus: ssl }).label).toBe(h.label);
        if (dns !== "verified") expect(h.label.toLowerCase()).not.toMatch(/live|connected|ssl/);
      });
    }
  }
  it("specific states", () => {
    expect(domainHealth({ dnsStatus: "not_checked", sslStatus: "not_started" }).tone).toBe("neutral");
    expect(domainHealth({ dnsStatus: "pending", sslStatus: "not_started" }).tone).toBe("warning");
    expect(domainHealth({ dnsStatus: "failed", sslStatus: "not_started" }).tone).toBe("danger");
    expect(domainHealth({ dnsStatus: "verified", sslStatus: "unknown" })).toMatchObject({ tone: "warning", nextStep: SSL_NOT_VERIFIED_COPY });
    expect(domainHealth({ dnsStatus: "verified", sslStatus: "failed" }).tone).toBe("danger");
    expect(domainHealth({ dnsStatus: "verified", sslStatus: "pending" }).tone).toBe("warning");
  });
});

describe("SEO preview", () => {
  it("truncates long titles and descriptions at a word boundary with an ellipsis", () => {
    const t = truncateText("word ".repeat(30), TITLE_DISPLAY_MAX);
    expect(t.truncated).toBe(true);
    expect(t.text.length).toBeLessThanOrEqual(TITLE_DISPLAY_MAX);
    expect(t.text.endsWith("…")).toBe(true);
    expect(truncateText("short", 60)).toEqual({ text: "short", truncated: false });
    expect(truncateText("x".repeat(60), 60).truncated).toBe(false);
    expect(truncateText("x".repeat(61), 60).truncated).toBe(true);
  });
  it("uses fallbacks and says so, never inventing text", () => {
    const p = buildSeoPreview({ title: "", description: "", url: "https://shop.example.com/products/red-scarf", fallbackTitle: "Red scarf · Aurora", fallbackDescription: "" });
    expect(p.title).toBe("Red scarf · Aurora");
    expect(p.usedFallbackTitle).toBe(true);
    expect(p.description).toBe("");
    expect(p.notes.join(" ")).toMatch(/No description set/);
    expect(p.displayUrl).toBe("shop.example.com › products › red-scarf");
  });
  it("flags truncation", () => {
    const p = buildSeoPreview({ title: "T".repeat(70), description: "d".repeat(170), url: "/" });
    expect(p.titleTruncated).toBe(true);
    expect(p.descriptionTruncated).toBe(true);
    expect(p.title.length).toBeLessThanOrEqual(TITLE_DISPLAY_MAX);
    expect(p.description.length).toBeLessThanOrEqual(DESCRIPTION_DISPLAY_MAX);
    expect(p.notes.length).toBe(2);
  });
  it("display url handles relative and encoded paths", () => {
    expect(displayUrlOf("/pages/about")).toBe("pages › about");
    expect(displayUrlOf("https://a.com/%E2%9C%93")).toBe("a.com › ✓");
    expect(displayUrlOf("")).toBe("");
  });
});

describe("redirect rules", () => {
  it("normalises paths and rejects external hosts, protected paths and junk", () => {
    expect(normalizeFromPath("/old/")).toEqual({ ok: true, path: "/old" });
    expect(normalizeFromPath("old").ok).toBe(false);
    expect(normalizeFromPath("/").ok).toBe(false);
    expect(normalizeFromPath("/a?x=1").ok).toBe(false);
    expect(normalizeFromPath("/cart").ok).toBe(false);
    expect(normalizeFromPath("/checkout/pay").ok).toBe(false);
    expect(normalizeFromPath("/api/x").ok).toBe(false);
    expect(normalizeFromPath("//evil.com/x").ok).toBe(false);
    expect(normalizeToPath("https://evil.com").ok).toBe(false);
    expect(normalizeToPath("//evil.com").ok).toBe(false);
    expect(normalizeToPath("javascript:alert(1)").ok).toBe(false);
    expect(normalizeToPath("/a\\b").ok).toBe(false);
    expect(normalizeToPath("/a#frag").ok).toBe(false);
    expect(normalizeToPath("/shop?category=sale")).toEqual({ ok: true, path: "/shop?category=sale" });
  });
  it("rejects self redirects and loops", () => {
    expect(checkRedirectGraph([], { fromPath: "/a", toPath: "/a" })).toMatch(/itself/);
    expect(checkRedirectGraph([{ fromPath: "/b", toPath: "/a" }], { fromPath: "/a", toPath: "/b" })).toMatch(/loop/);
    const chain = [{ fromPath: "/b", toPath: "/c" }, { fromPath: "/c", toPath: "/a" }];
    expect(checkRedirectGraph(chain, { fromPath: "/a", toPath: "/b" })).toMatch(/loop/);
  });
  it("allows chains up to 3 hops and rejects longer, counting both directions", () => {
    const e = (f: string, t: string) => ({ fromPath: f, toPath: t });
    expect(checkRedirectGraph([e("/b", "/c"), e("/c", "/d")], e("/a", "/b"))).toBeNull(); // a>b>c>d = 3
    expect(checkRedirectGraph([e("/b", "/c"), e("/c", "/d"), e("/d", "/e")], e("/a", "/b"))).toMatch(/chain/); // 4
    expect(checkRedirectGraph([e("/a", "/b"), e("/b", "/c")], e("/c", "/d"))).toBeNull(); // 3
    expect(checkRedirectGraph([e("/a", "/b"), e("/b", "/c"), e("/c", "/d")], e("/d", "/e"))).toMatch(/chain/);
    // New edge in the middle of two existing chains.
    expect(checkRedirectGraph([e("/a", "/b"), e("/c", "/d")], e("/b", "/c"))).toBeNull(); // a>b>c>d = 3
    expect(checkRedirectGraph([e("/z", "/a"), e("/a", "/b"), e("/c", "/d")], e("/b", "/c"))).toMatch(/chain/);
  });
  it("replacing an existing from_path ignores its old edge; enforces the per-store cap", () => {
    expect(checkRedirectGraph([{ fromPath: "/a", toPath: "/b" }], { fromPath: "/a", toPath: "/c" })).toBeNull();
    const many = Array.from({ length: MAX_REDIRECTS_PER_STORE }, (_, i) => ({ fromPath: `/p${i}`, toPath: "/x" }));
    expect(checkRedirectGraph(many, { fromPath: "/new", toPath: "/x" })).toMatch(/at most 500/);
  });
  it("query on the target does not hide a loop", () => {
    expect(checkRedirectGraph([{ fromPath: "/b", toPath: "/a" }], { fromPath: "/a", toPath: "/b?x=1" })).toMatch(/loop/);
  });
});

describe("custom-domain routing decision", () => {
  const cfg = (over: Partial<RoutingConfig> = {}): RoutingConfig => ({
    rootDomain: "shops.example.net",
    allowLocalhostFallback: false,
    trustForwardedHost: false,
    customDomains: { enabled: true, platformHosts: ["app.example.net"] },
    ...over,
  });
  const at = (host: string, pathname = "/") => decideStorefrontRoute({ host, pathname }, cfg());
  it("sends unknown dotted hosts to /d/<host> when enabled", () => {
    expect(at("www.merchant.com", "/products/x")).toEqual({ action: "rewrite_custom", pathname: "/d/www.merchant.com/products/x", hostname: "www.merchant.com" });
    expect(at("merchant.com")).toMatchObject({ action: "rewrite_custom", pathname: "/d/merchant.com" });
  });
  it("never captures platform hosts, IPs, localhost, internal or framework paths", () => {
    expect(at("shops.example.net").action).toBe("pass");
    expect(at("app.shops.example.net").action).toBe("pass");
    expect(at("app.example.net").action).toBe("pass");
    expect(at("127.0.0.1:3000").action).toBe("pass");
    expect(at("localhost:3000").action).toBe("pass");
    expect(at("internal-web").action).toBe("pass");
    expect(at("merchant.com", "/api/health").action).toBe("pass");
    expect(at("merchant.com", "/_next/static/x.js").action).toBe("pass");
  });
  it("is off unless enabled", () => {
    expect(decideStorefrontRoute({ host: "merchant.com", pathname: "/" }, cfg({ customDomains: { enabled: false, platformHosts: [] } })).action).toBe("pass");
    expect(decideStorefrontRoute({ host: "merchant.com", pathname: "/" }, { rootDomain: "", allowLocalhostFallback: false, trustForwardedHost: false }).action).toBe("pass");
  });
  it("store subdomains still route as before", () => {
    expect(at("aurora.shops.example.net")).toMatchObject({ action: "rewrite", pathname: "/s/aurora" });
  });
});

describe("sitemap and robots rendering", () => {
  it("escapes XML and caps nothing beyond input", () => {
    const xml = renderSitemapXml([{ loc: "https://a.com/shop?category=x&y=<z>", lastmod: new Date("2026-01-02T03:04:05.000Z") }]);
    expect(xml).toContain("&amp;y=&lt;z&gt;");
    expect(xml).toContain("<lastmod>2026-01-02T03:04:05.000Z</lastmod>");
    expect(xml.startsWith('<?xml version="1.0"')).toBe(true);
  });
  it("robots disallows cart/checkout/order when open and everything when closed", () => {
    const open = renderRobotsTxt({ open: true, origin: "https://a.com/", basePath: "" });
    for (const p of ["/cart", "/checkout", "/order"]) expect(open).toContain(`Disallow: ${p}\n`);
    expect(open).toContain("Sitemap: https://a.com/sitemap.xml");
    const pathMode = renderRobotsTxt({ open: true, origin: "https://app.test/s/aurora", basePath: "/s/aurora" });
    expect(pathMode).toContain("Disallow: /s/aurora/cart");
    const closed = renderRobotsTxt({ open: false, origin: "", basePath: "" });
    expect(closed).toBe("User-agent: *\nDisallow: /\n");
    expect(closed).not.toMatch(/Sitemap/);
  });
});

describe("permission matrix: domain.manage and seo.manage", () => {
  it("domain.manage is owner and admin only", () => {
    expect(actions).toContain("domain.manage");
    expect(can("owner", "domain.manage")).toBe(true);
    expect(can("admin", "domain.manage")).toBe(true);
    for (const r of ["manager", "staff", "analyst"] as const) expect(can(r, "domain.manage")).toBe(false);
  });
  it("seo.manage is owner, admin and manager", () => {
    expect(actions).toContain("seo.manage");
    for (const r of ["owner", "admin", "manager"] as const) expect(can(r, "seo.manage")).toBe(true);
    for (const r of ["staff", "analyst"] as const) expect(can(r, "seo.manage")).toBe(false);
  });
});
