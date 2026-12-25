import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/factory";
import { createPlatformAdmin, platformSignIn } from "@/server/modules/platform-auth";
import { getPlatformOverview, listPlatformTenants } from "@/server/modules/platform-admin";
import { RateLimiter } from "@/server/security/rate-limit";
import { isPlatformPath } from "@/lib/platform-flag";
import { loadConfig } from "@/server/config";
import { createFirstPlatformAdmin } from "../../scripts/create-platform-admin";
import { freshDb } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const PASSWORD = "Correct-Horse-Battery-9";
const owner = { adminId: "x", email: "x@example.test", role: "platform_owner" as const, name: "x" };

describe("platform fixes (review + bug hunt)", () => {
  it("flooding junk emails cannot flush a real admin's lockout", async () => {
    const email = `real-${Date.now()}@example.test`;
    await createPlatformAdmin(db, { email, name: "Real", password: PASSWORD });
    const limiters = {
      perIp: new RateLimiter(100000, 1000),
      perEmail: new RateLimiter(2, 1 / 3600, 5, "t_email"),
    };
    for (let i = 0; i < 2; i++) await expect(platformSignIn(db, { email, password: "wrong-pass-1", ip: "1.1.1.1" }, limiters)).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(platformSignIn(db, { email, password: PASSWORD, ip: "1.1.1.1" }, limiters)).rejects.toMatchObject({ code: "rate_limited" });
    for (let i = 0; i < 40; i++) await platformSignIn(db, { email: `junk${i}@example.test`, password: "x-wrong-1", ip: "9.9.9.9" }, limiters).catch(() => undefined);
    await expect(platformSignIn(db, { email, password: PASSWORD, ip: "2.2.2.2" }, limiters)).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("a global backstop stops spoofed-IP floods", async () => {
    const limiters = {
      perIp: new RateLimiter(100000, 1000),
      perEmail: new RateLimiter(100000, 1000),
      global: new RateLimiter(3, 1 / 3600, 10, "t_global"),
    };
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      const e = await platformSignIn(db, { email: `a${i}@example.test`, password: "wrong-pass-1", ip: `10.0.0.${i}` }, limiters).catch((x) => x);
      codes.push(e.code);
    }
    expect(codes.slice(0, 3)).toEqual(["unauthenticated", "unauthenticated", "unauthenticated"]);
    expect(codes.slice(3).every((c) => c === "rate_limited")).toBe(true);
  });

  it("a NUL byte or lone surrogate in the search does not crash", async () => {
    await expect(listPlatformTenants(db, owner, { q: "ab\u0000cd" })).resolves.toMatchObject({ total: 0 });
    await expect(listPlatformTenants(db, owner, { q: "ab\ud800cd" })).resolves.toBeDefined();
  });

  it("overview says 'unreachable' instead of crashing when the database is gone", async () => {
    const dead = { execute: async () => { throw new Error("down"); } } as unknown as Db;
    const o = await getPlatformOverview(dead, owner);
    expect(o.database).toBe("unreachable");
    expect(o.tenants).toBe(0);
  });

  it("proxy path check sees through encoding and extra slashes", () => {
    for (const p of ["//platform", "/%70latform/login", "/%2570latform", "/Platform", "/platform//tenants", "/api//platform/x"]) expect(isPlatformPath(p)).toBe(true);
    for (const p of ["/platformer", "/s/platform", "/%"]) expect(isPlatformPath(p)).toBe(false);
  });

  it("production refuses the portal without PLATFORM_TOTP_KEY; the old no-2FA switch no longer helps", () => {
    const base = { NODE_ENV: "production", DATABASE_URL: "postgres://u:p@h/db", APP_URL: "https://example.test", STORE_ROOT_DOMAIN: "example.test", PLATFORM_ADMIN_ENABLED: "true" };
    expect(() => loadConfig(base)).toThrow(/PLATFORM_TOTP_KEY/);
    expect(() => loadConfig({ ...base, PLATFORM_ADMIN_ALLOW_NO_2FA: "true" })).toThrow(/PLATFORM_TOTP_KEY/);
    expect(() => loadConfig({ ...base, PLATFORM_TOTP_KEY: Buffer.alloc(32, 1).toString("base64") })).not.toThrow();
    expect(() => loadConfig({ ...base, PLATFORM_ADMIN_ENABLED: "" })).not.toThrow();
  });

  it("the admin script names the invalid field", async () => {
    const lines: string[] = [];
    await expect(
      createFirstPlatformAdmin(db, { PLATFORM_ADMIN_EMAIL: `s${Date.now()}@example.test`, PLATFORM_ADMIN_NAME: "n".repeat(300) }, (l) => lines.push(l)),
    ).rejects.toThrow(/name/i);
  });
});
