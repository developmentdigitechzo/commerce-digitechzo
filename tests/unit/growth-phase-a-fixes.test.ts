import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "@/server/config";
import { checkRedirectGraph, normalizeFromPath, normalizeToPath } from "@/lib/redirect-rules";
import { hostnameDisplay, isApexHost, validateHostname } from "@/lib/hostname";
import { customDomainRouting, decideStorefrontRoute, type RoutingConfig } from "@/lib/storefront-routing";
import { instructionsFor } from "@/server/modules/domains";
import { seoInput } from "@/server/modules/seo";

describe("B3/B4 redirect normalisation: one normaliser for from and to", () => {
  it("to-path collapses inner slashes, strips the trailing slash before a query, lowercases the path only", () => {
    expect(normalizeToPath("/a//b")).toEqual({ ok: true, path: "/a/b" });
    expect(normalizeToPath("/b/?x=1")).toEqual({ ok: true, path: "/b?x=1" });
    expect(normalizeToPath("/Shop/Sale?Category=Sale")).toEqual({ ok: true, path: "/shop/sale?Category=Sale" });
    expect(normalizeFromPath("/A//B/")).toEqual({ ok: true, path: "/a/b" });
    expect(normalizeFromPath("/a/b")).toEqual(normalizeFromPath("/a//b/"));
  });
  it("percent-escapes are compared in one canonical form (unreserved decoded, hex case folded)", () => {
    expect(normalizeFromPath("/%41bc")).toEqual({ ok: true, path: "/abc" });
    expect(normalizeToPath("/caf%C3%A9")).toEqual(normalizeToPath("/caf%c3%a9"));
  });
  it("dot segments are refused", () => {
    expect(normalizeToPath("/a/../b").ok).toBe(false);
    expect(normalizeFromPath("/a/./b").ok).toBe(false);
  });
  it("B3: '/a' -> '/b/?x=1' then '/b' -> '/a' is a loop", () => {
    const first = normalizeToPath("/b/?x=1");
    expect(first.ok).toBe(true);
    const existing = [{ fromPath: "/a", toPath: first.ok ? first.path : "" }];
    const to = normalizeToPath("/a");
    expect(checkRedirectGraph(existing, { fromPath: "/b", toPath: to.ok ? to.path : "" })).toMatch(/loop/);
  });
  it("B4: '/x' -> '/a//b' is stored collapsed and '/a/b' -> '/x' is then a loop", () => {
    const to = normalizeToPath("/a//b");
    expect(to).toEqual({ ok: true, path: "/a/b" });
    const existing = [{ fromPath: "/x", toPath: to.ok ? to.path : "" }];
    const from = normalizeFromPath("/a/b");
    expect(checkRedirectGraph(existing, { fromPath: from.ok ? from.path : "", toPath: "/x" })).toMatch(/loop/);
  });
  it("case variants of the same path are the same node", () => {
    const existing = [{ fromPath: "/old", toPath: normalizeToPath("/New").ok ? "/new" : "" }];
    const from = normalizeFromPath("/NEW");
    expect(checkRedirectGraph(existing, { fromPath: from.ok ? from.path : "", toPath: "/old" })).toMatch(/loop/);
  });
});

describe("B13 apex detection with multi-part public suffixes", () => {
  it("treats one label + suffix as apex, deeper names as subdomains", () => {
    for (const h of ["example.com", "example.co.in", "example.com.au", "example.co.uk", "shop.co.nz", "x.com.br", "x.co.jp", "x.org.in"]) expect(isApexHost(h), h).toBe(true);
    for (const h of ["www.example.com", "shop.example.co.in", "www.example.co.uk", "a.b.example.com.au"]) expect(isApexHost(h), h).toBe(false);
  });
  it("instructionsFor warns about CNAME on a root only for apex hosts", () => {
    const note = (hostname: string) => {
      process.env.STORE_DOMAIN_TARGET = "edge.hosting.test.net";
      const r = instructionsFor({ hostname, verificationToken: "t" }).routing;
      process.env.STORE_DOMAIN_TARGET = "";
      return r.note;
    };
    expect(note("example.co.in")).toMatch(/ALIAS/);
    expect(note("example.com")).toMatch(/ALIAS/);
    expect(note("shop.example.co.in")).not.toMatch(/ALIAS/);
    expect(note("www.example.co.uk")).not.toMatch(/ALIAS/);
  });
});

describe("B14 international names", () => {
  it("shows unicode and punycode and flags IDN; ASCII names are not IDN", () => {
    const d = hostnameDisplay("xn--80ak6aa92e.com");
    expect(d.isIdn).toBe(true);
    expect(d.punycode).toBe("xn--80ak6aa92e.com");
    expect(d.unicode).toBe("аррӏе.com");
    expect(hostnameDisplay("shop.example.com")).toMatchObject({ isIdn: false, unicode: "shop.example.com" });
    // Not rejected: legitimate and look-alike whole-script names are both accepted (shown with an acknowledgment instead).
    expect(validateHostname("xn--80ak6aa92e.com").ok).toBe(true);
  });
});

describe("B16 SEO text fields", () => {
  const base = { entityType: "home" as const, metaTitle: "", metaDescription: "", robots: "index" as const, ogTitle: "", ogDescription: "" };
  it("rejects bidi controls and zero-width spaces in every text field, keeps Indic joiners", () => {
    for (const bad of ["a‮b", "a⁦b", "a⁩b", "a​b", "a‪b", "a‎b"]) {
      for (const field of ["metaTitle", "metaDescription", "ogTitle", "ogDescription"] as const) {
        expect(seoInput.safeParse({ ...base, [field]: bad }).success, `${field} ${JSON.stringify(bad)}`).toBe(false);
      }
    }
    expect(seoInput.safeParse({ ...base, metaTitle: "क्‍ष नमस्ते" }).success).toBe(true);
  });
});

describe("#4 custom-domain routing fails closed", () => {
  const env = (o: Record<string, string>) => o as Record<string, string | undefined>;
  it("is on only when STORE_DOMAIN_TARGET is set AND APP_URL has a valid host", () => {
    expect(customDomainRouting(env({ STORE_DOMAIN_TARGET: "edge.example.net", APP_URL: "https://app.example.com" }))).toMatchObject({ enabled: true, platformHosts: ["app.example.com"] });
    expect(customDomainRouting(env({ STORE_DOMAIN_TARGET: "", APP_URL: "https://app.example.com" })).enabled).toBe(false);
  });
  it("stays off with a warning when APP_URL is missing or unusable", () => {
    for (const app of ["", "not a url", "app.example.com"]) {
      const r = customDomainRouting(env({ STORE_DOMAIN_TARGET: "edge.example.net", APP_URL: app }));
      expect(r.enabled, app).toBe(false);
      expect(r.warning).toMatch(/APP_URL/);
    }
  });
  it("the app host is then never rewritten to /d/<host>", () => {
    const r = customDomainRouting(env({ STORE_DOMAIN_TARGET: "edge.example.net" }));
    const cfg: RoutingConfig = { rootDomain: "shops.example.net", allowLocalhostFallback: false, trustForwardedHost: false, customDomains: { enabled: r.enabled, platformHosts: r.platformHosts } };
    expect(decideStorefrontRoute({ host: "app.example.com", pathname: "/app" }, cfg).action).toBe("pass");
  });
  it("production config rejects STORE_DOMAIN_TARGET without a valid APP_URL", () => {
    const prod = { NODE_ENV: "production", DATABASE_URL: "postgres://u:pw@db.example.com:5432/app", STORE_ROOT_DOMAIN: "shops.example.com", STORE_DOMAIN_TARGET: "edge.example.net" };
    expect(() => loadConfig({ ...prod, APP_URL: "https://app.example.com" })).not.toThrow();
    let err: ConfigError | undefined;
    try {
      loadConfig(prod);
    } catch (e) {
      err = e as ConfigError;
    }
    expect(err?.message).toContain("STORE_DOMAIN_TARGET");
  });
});
