import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { loadConfig } from "@/server/config";
import { isPlatformEnabled, isPlatformPath, platformCookieName } from "@/lib/platform-flag";
import { platformActions, platformCan, platformAuthorize, platformRoles } from "@/server/platform/permissions";
import { decideStorefrontRoute } from "@/lib/storefront-routing";
import { isValidSlug } from "@/server/modules/store-slug";
import { proxy } from "@/proxy";

describe("platform permission matrix", () => {
  it("owner may do everything, read-only support may not read the platform audit trail", () => {
    for (const a of platformActions) expect(platformCan("platform_owner", a)).toBe(true);
    expect(platformCan("platform_support_readonly", "platform.overview.read")).toBe(true);
    expect(platformCan("platform_support_readonly", "platform.tenants.list")).toBe(true);
    expect(platformCan("platform_support_readonly", "platform.tenant.read")).toBe(true);
    expect(platformCan("platform_support_readonly", "platform.audit.read")).toBe(false);
  });

  it("every role/action pair is explicit; the only write action is limits.manage and it is platform owner only", () => {
    expect([...platformRoles]).toEqual(["platform_owner", "platform_support_readonly"]);
    const writes = platformActions.filter((a) => !/\.(read|list)$/.test(a));
    expect(writes).toEqual(["platform.limits.manage"]);
    expect(platformCan("platform_owner", "platform.limits.manage")).toBe(true);
    expect(platformCan("platform_support_readonly", "platform.limits.manage")).toBe(false);
  });

  it("platformAuthorize throws forbidden for a denied or unknown role", () => {
    const ctx = { adminId: "a", email: "x@example.test", role: "platform_support_readonly" as const };
    expect(() => platformAuthorize(ctx, "platform.audit.read")).toThrowError(expect.objectContaining({ code: "forbidden" }));
    expect(() => platformAuthorize({ ...ctx, role: "merchant_owner" as never }, "platform.overview.read")).toThrowError(
      expect.objectContaining({ code: "forbidden" }),
    );
    expect(() => platformAuthorize(ctx, "platform.overview.read")).not.toThrow();
  });
});

describe("platform flag and routing", () => {
  it("is off unless exactly PLATFORM_ADMIN_ENABLED=true", () => {
    expect(isPlatformEnabled({})).toBe(false);
    expect(isPlatformEnabled({ PLATFORM_ADMIN_ENABLED: "" })).toBe(false);
    expect(isPlatformEnabled({ PLATFORM_ADMIN_ENABLED: "1" })).toBe(false);
    expect(isPlatformEnabled({ PLATFORM_ADMIN_ENABLED: "yes" })).toBe(false);
    expect(isPlatformEnabled({ PLATFORM_ADMIN_ENABLED: "true" })).toBe(true);
    expect(isPlatformEnabled({ PLATFORM_ADMIN_ENABLED: " TRUE " })).toBe(true);
  });

  it("recognises portal paths only", () => {
    for (const p of ["/platform", "/platform/", "/platform/login", "/platform/tenants/abc", "/api/platform", "/api/platform/x"]) expect(isPlatformPath(p)).toBe(true);
    for (const p of ["/", "/app", "/platformer", "/s/platform", "/api/health", "/x/platform"]) expect(isPlatformPath(p)).toBe(false);
  });

  it("uses a __Host- cookie in production and a plain name elsewhere; never the merchant name", () => {
    expect(platformCookieName("production")).toBe("__Host-dtz_platform");
    expect(platformCookieName("development")).toBe("dtz_platform");
    expect(platformCookieName("production")).not.toBe("dtz_session");
  });

  it("startup config does not break when PLATFORM_ADMIN_ENABLED is unset, in production too", () => {
    const prod = { NODE_ENV: "production", DATABASE_URL: "postgres://u:p@h:5432/d", APP_URL: "https://app.example.test", STORE_ROOT_DOMAIN: "shops.example.test" };
    expect(loadConfig(prod).platformAdminEnabled).toBe(false);
    // Turning the portal on in production needs the key that encrypts staff two-step secrets (BL-PLT-23).
    expect(() => loadConfig({ ...prod, PLATFORM_ADMIN_ENABLED: "true" })).toThrow(/PLATFORM_TOTP_KEY/);
    const key = Buffer.alloc(32, 7).toString("base64");
    expect(loadConfig({ ...prod, PLATFORM_ADMIN_ENABLED: "true", PLATFORM_TOTP_KEY: key }).platformAdminEnabled).toBe(true);
    expect(loadConfig({}).platformAdminEnabled).toBe(false);
  });

  it("a store host never maps onto the portal; /platform there is a store path", () => {
    const cfg = { rootDomain: "shops.example.test", allowLocalhostFallback: false, trustForwardedHost: false };
    const d = decideStorefrontRoute({ host: "aurora.shops.example.test", pathname: "/platform/tenants" }, cfg);
    expect(d).toEqual({ action: "rewrite", pathname: "/s/aurora/platform/tenants", slug: "aurora" });
    // A store may not take the name `platform`, so platform.<root> is never a store either.
    expect(isValidSlug("platform")).toBe(false);
  });
});

describe("proxy fails closed for the portal", () => {
  const req = (path: string, host = "localhost:3000") => new NextRequest(`http://${host}${path}`, { headers: { host } });
  const withEnv = (v: string | undefined, fn: () => void) => {
    const old = process.env.PLATFORM_ADMIN_ENABLED;
    if (v === undefined) delete process.env.PLATFORM_ADMIN_ENABLED;
    else process.env.PLATFORM_ADMIN_ENABLED = v;
    try {
      fn();
    } finally {
      if (old === undefined) delete process.env.PLATFORM_ADMIN_ENABLED;
      else process.env.PLATFORM_ADMIN_ENABLED = old;
    }
  };

  it("answers 404 for every portal path when disabled, keeping the CSP", () => {
    withEnv(undefined, () => {
      for (const p of ["/platform", "/platform/login", "/platform/tenants/x", "/api/platform/overview"]) {
        const res = proxy(req(p));
        expect(res.status).toBe(404);
        expect(res.headers.get("content-security-policy")).toContain("default-src");
      }
      expect(proxy(req("/login")).status).toBe(200);
    });
  });

  it("passes through when enabled (the page then enforces its own session check)", () => {
    withEnv("true", () => {
      const res = proxy(req("/platform/login"));
      expect(res.status).toBe(200);
      expect(res.headers.get("content-security-policy")).toContain("default-src");
    });
  });
});

import { formatAge, formatMicros } from "@/lib/platform-format";

describe("platform formatting", () => {
  it("shows AI cost with its currency and never mixes currencies", () => {
    expect(formatMicros("USD", 2_500_000)).toBe("USD 2.50");
    expect(formatMicros("INR", 1234)).toBe("INR 0.0012");
    expect(formatAge(45)).toBe("45 s");
    expect(formatAge(3700)).toBe("1 h 1 min");
  });
});
