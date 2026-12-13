import { describe, expect, it } from "vitest";
import { classifyHost, decideStorefrontRoute, parseHost, storeOrigin, type RoutingConfig } from "@/lib/storefront-routing";
import { firstParagraph, parsePageBody } from "@/lib/page-body";
import { THEME_PRESETS, THEME_PRESET_KEYS, themeStyleVars } from "@/lib/storefront-themes";
import { actions, can } from "@/server/tenancy/permissions";
import { escapeLike } from "@/server/modules/storefront";
import { jsonLdString } from "@/components/storefront/views";

const cfg = (over: Partial<RoutingConfig> = {}): RoutingConfig => ({ rootDomain: "shops.example.com", allowLocalhostFallback: false, trustForwardedHost: false, ...over });
const route = (host: string | null, pathname = "/", c = cfg(), forwardedHost?: string) => decideStorefrontRoute({ host, pathname, forwardedHost }, c);

describe("parseHost", () => {
  it("lowercases, strips the port and trailing dot", () => {
    expect(parseHost("Acme.Shops.Example.com:8080")).toEqual({ hostname: "acme.shops.example.com", port: "8080" });
    expect(parseHost("acme.shops.example.com.")).toEqual({ hostname: "acme.shops.example.com", port: null });
  });
  it("rejects malformed hosts", () => {
    for (const bad of ["", " ", "a b.com", "a..com", "-a.com", "a.com:99999", "a.com:12:3", "[::1]", "user@evil.com", "a.com/x", "a_b.com", "a.com:", "x".repeat(300), null, undefined]) {
      expect(parseHost(bad as string | null)).toBeNull();
    }
  });
});

describe("decideStorefrontRoute", () => {
  it("rewrites <slug>.<root> to /s/<slug>/...", () => {
    expect(route("acme.shops.example.com", "/")).toEqual({ action: "rewrite", pathname: "/s/acme", slug: "acme" });
    expect(route("Acme.Shops.Example.com:443", "/shop")).toEqual({ action: "rewrite", pathname: "/s/acme/shop", slug: "acme" });
    expect(route("acme.shops.example.com", "/products/scarf")).toMatchObject({ pathname: "/s/acme/products/scarf" });
  });
  it("passes platform hosts, unrelated hosts and reserved labels through", () => {
    for (const h of ["shops.example.com", "www.shops.example.com", "app.shops.example.com", "api.shops.example.com", "other.com", "localhost:3000", null]) {
      expect(route(h, "/app")).toEqual({ action: "pass" });
    }
  });
  it("keeps /_next and /api untouched on a store host", () => {
    expect(route("acme.shops.example.com", "/_next/static/x.js")).toEqual({ action: "pass" });
    expect(route("acme.shops.example.com", "/api/v1/events")).toEqual({ action: "pass" });
    // ...but does not treat look-alike prefixes as framework paths.
    expect(route("acme.shops.example.com", "/apiary")).toMatchObject({ action: "rewrite" });
  });
  it("answers 404 for malformed or nested store labels", () => {
    expect(route("a.b.shops.example.com")).toEqual({ action: "notfound" });
    expect(route("-x.shops.example.com")).toEqual({ action: "pass" }); // not parseable as a host at all: treated as platform, never a tenant
    expect(route("ab.shops.example.com")).toEqual({ action: "notfound" }); // too short for a slug
    expect(route("a_b.shops.example.com")).toEqual({ action: "pass" });
  });
  it("host mode is off when the root domain is empty", () => {
    expect(route("acme.shops.example.com", "/", cfg({ rootDomain: "" }))).toEqual({ action: "pass" });
    expect(route("acme.localhost:3000", "/", cfg({ rootDomain: "" }))).toEqual({ action: "pass" });
  });
  it("supports <slug>.localhost in dev (any port) and an explicit root with a port", () => {
    const dev = cfg({ rootDomain: "", allowLocalhostFallback: true });
    expect(route("acme.localhost:3000", "/shop", dev)).toEqual({ action: "rewrite", pathname: "/s/acme/shop", slug: "acme" });
    expect(route("localhost:3000", "/", dev)).toEqual({ action: "pass" });
    const e2e = cfg({ rootDomain: "localhost:3411" });
    expect(route("acme.localhost:3411", "/", e2e)).toMatchObject({ action: "rewrite" });
    expect(route("acme.localhost:3000", "/", e2e)).toEqual({ action: "pass" });
  });
  it("ignores X-Forwarded-Host unless explicitly trusted", () => {
    expect(route("shops.example.com", "/", cfg(), "acme.shops.example.com")).toEqual({ action: "pass" });
    expect(route("shops.example.com", "/", cfg({ trustForwardedHost: true }), "acme.shops.example.com, evil.com")).toMatchObject({ action: "rewrite", slug: "acme" });
    // A garbage forwarded value falls back to the real Host.
    expect(route("acme.shops.example.com", "/", cfg({ trustForwardedHost: true }), "bad host")).toMatchObject({ action: "rewrite", slug: "acme" });
  });
  it("path traversal-looking paths stay under the store's own prefix", () => {
    const d = route("acme.shops.example.com", "/../app/stores");
    expect(d).toMatchObject({ action: "rewrite" });
    if (d.action === "rewrite") expect(d.pathname.startsWith("/s/acme/")).toBe(true);
  });
  it("classifyHost / storeOrigin helpers", () => {
    expect(classifyHost(parseHost("acme.shops.example.com"), cfg())).toEqual({ kind: "store", label: "acme" });
    expect(storeOrigin("acme", "shops.example.com")).toBe("https://acme.shops.example.com");
    expect(storeOrigin("acme", "localhost:3411")).toBe("http://acme.localhost:3411");
    expect(storeOrigin("acme", "")).toBeNull();
  });
});

describe("page body parser", () => {
  it("parses headings, lists and paragraphs and never produces HTML", () => {
    const blocks = parsePageBody("# Title\nline one\nline two\n\n- a\n- b\n\n## Sub\n<script>alert(1)</script>");
    expect(blocks).toEqual([
      { type: "h2", text: "Title" },
      { type: "p", text: "line one line two" },
      { type: "ul", items: ["a", "b"] },
      { type: "h3", text: "Sub" },
      { type: "p", text: "<script>alert(1)</script>" }, // plain text; React escapes it on render
    ]);
  });
  it("firstParagraph trims", () => {
    expect(firstParagraph("# H\n\n" + "x".repeat(500), 50)).toHaveLength(50);
    expect(firstParagraph("# only heading")).toBe("");
  });
});

describe("themes, permissions, escaping", () => {
  it("every preset has complete tokens and unknown presets fall back to classic", () => {
    for (const k of THEME_PRESET_KEYS) {
      for (const v of Object.values(THEME_PRESETS[k].tokens)) expect(v).toBeTruthy();
    }
    expect(themeStyleVars("nope")["--sf-bg"]).toBe(THEME_PRESETS.classic.tokens.bg);
  });
  it("storefront.manage: owner/admin/manager only", () => {
    expect(actions).toContain("storefront.manage");
    for (const r of ["owner", "admin", "manager"] as const) expect(can(r, "storefront.manage")).toBe(true);
    for (const r of ["staff", "analyst"] as const) expect(can(r, "storefront.manage")).toBe(false);
  });
  it("escapeLike neutralises LIKE metacharacters", () => {
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
  });
  it("jsonLdString cannot close the script tag", () => {
    expect(jsonLdString({ name: "</script><b>" })).not.toContain("</script>");
  });
});
