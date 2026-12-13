import { describe, expect, it } from "vitest";
import { buildCsp, newCspNonce, staticSecurityHeaders, HSTS_VALUE } from "@/lib/security-headers";
import { ConfigError, loadConfig } from "@/server/config";
import { createLogger, requestIdFrom, sanitizeLogValue } from "@/server/logging";
import { checkReadiness } from "@/server/readiness";

describe("security headers", () => {
  it("production CSP: nonce, no unsafe-eval, no unsafe-inline scripts, no third-party hosts, not framable", () => {
    const csp = buildCsp({ nonce: "abc123" });
    expect(csp).toContain("script-src 'self' 'nonce-abc123'");
    expect(csp).not.toContain("unsafe-eval");
    const script = csp.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(script).not.toContain("unsafe-inline");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).not.toMatch(/https?:\/\//);
    expect(csp).toContain("upgrade-insecure-requests");
  });
  it("development CSP adds eval only for tooling", () => {
    const csp = buildCsp({ nonce: "n", dev: true });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });
  it("nonces are unique and base64", () => {
    const a = newCspNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(newCspNonce()).not.toBe(a);
  });
  it("HSTS only when the flag is on", () => {
    expect(staticSecurityHeaders({ hsts: false })["Strict-Transport-Security"]).toBeUndefined();
    expect(staticSecurityHeaders({ hsts: true })["Strict-Transport-Security"]).toBe(HSTS_VALUE);
    const h = staticSecurityHeaders({ hsts: false });
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBeDefined();
    expect(h["Permissions-Policy"]).toContain("camera=()");
  });
});

describe("config validation", () => {
  const good = {
    NODE_ENV: "production",
    DATABASE_URL: "postgres://u:supersecretpw@db.example.com:5432/app",
    APP_URL: "https://app.example.com/",
    STORE_ROOT_DOMAIN: "shops.example.com",
  };
  it("accepts a complete production config and normalises it", () => {
    const c = loadConfig(good);
    expect(c.isProduction).toBe(true);
    expect(c.appUrl).toBe("https://app.example.com");
    expect(c.rateLimitStore).toBe("memory");
  });
  it("dev needs nothing", () => {
    const c = loadConfig({});
    expect(c.env).toBe("development");
    expect(c.usesEmbeddedDb).toBe(true);
  });
  it("production reports every problem and never prints secret values", () => {
    let err: ConfigError | undefined;
    try {
      loadConfig({ NODE_ENV: "production", DATABASE_URL: "mysql://root:hunter2hunter2@h/db", APP_URL: "http://x.example.com", WORKER_ROUTE_ENABLED: "true" });
    } catch (e) {
      err = e as ConfigError;
    }
    expect(err).toBeInstanceOf(ConfigError);
    const text = err!.message;
    expect(text).toContain("DATABASE_URL");
    expect(text).toContain("APP_URL must use https");
    expect(text).toContain("STORE_ROOT_DOMAIN is required");
    expect(text).toContain("WORKER_SECRET is required");
    expect(text).not.toContain("hunter2");
  });
  it("production without DATABASE_URL is refused unless embedded is explicitly allowed", () => {
    const { DATABASE_URL: _omit, ...rest } = good;
    expect(() => loadConfig(rest)).toThrow(/DATABASE_URL is required/);
    expect(loadConfig({ ...rest, ALLOW_EMBEDDED_DB: "true" }).usesEmbeddedDb).toBe(true);
  });
  it("worker secret must be long enough and is not echoed", () => {
    expect(() => loadConfig({ WORKER_ROUTE_ENABLED: "true", WORKER_SECRET: "short" })).toThrow(/at least 32/);
    expect(loadConfig({ WORKER_ROUTE_ENABLED: "true", WORKER_SECRET: "x".repeat(40) }).workerRouteEnabled).toBe(true);
  });
  it("rejects bad enums and hosts", () => {
    expect(() => loadConfig({ RATE_LIMIT_STORE: "redis" })).toThrow(/RATE_LIMIT_STORE/);
    expect(() => loadConfig({ STORE_ROOT_DOMAIN: "https://shops.example.com/" })).toThrow(/STORE_ROOT_DOMAIN/);
    expect(() => loadConfig({ HSTS_ENABLED: "true", APP_URL: "http://app.example.com" })).toThrow(/HSTS_ENABLED/);
  });
});

describe("structured logging", () => {
  function capture() {
    const lines: string[] = [];
    return { lines, log: createLogger({}, (l) => lines.push(l)) };
  }
  it("emits one JSON line per record and redacts seeded secrets in values and by key", () => {
    const { lines, log } = capture();
    log.info("hello", {
      requestId: "req_12345678",
      note: "key is dtz_sk_ABCDEF1234567890abcdef and card 4242 4242 4242 4242",
      password: "p@ssw0rd-visible",
      nested: { authorization: "Bearer abcdefghijklmnopqrstuvwxyz", ok: 1 },
      err: new Error("failed with sk-abcdefghijklmnopqrstuvwxyz0123"),
    });
    expect(lines).toHaveLength(1);
    const out = lines[0]!;
    const rec = JSON.parse(out);
    expect(rec.level).toBe("info");
    expect(rec.requestId).toBe("req_12345678");
    expect(out).not.toContain("dtz_sk_ABCDEF");
    expect(out).not.toContain("4242 4242");
    expect(out).not.toContain("p@ssw0rd");
    expect(out).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(rec.nested.ok).toBe(1);
  });
  it("child loggers carry fields; sink errors never throw; size is bounded", () => {
    const { lines, log } = capture();
    log.child({ requestId: "r1" }).warn("x", { big: "a".repeat(10_000), arr: Array.from({ length: 100 }, (_, i) => i) });
    const rec = JSON.parse(lines[0]!);
    expect(rec.requestId).toBe("r1");
    expect(rec.big.length).toBeLessThan(2100);
    expect(rec.arr).toHaveLength(20);
    expect(() => createLogger({}, () => { throw new Error("disk full"); }).error("boom")).not.toThrow();
  });
  it("circular and deep objects do not hang", () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(JSON.stringify(sanitizeLogValue(a))).toContain("depth limit");
  });
  it("request ids: keep well-formed inbound, replace junk", () => {
    expect(requestIdFrom(new Headers({ "x-request-id": "abc-12345678" }))).toBe("abc-12345678");
    expect(requestIdFrom(new Headers({ "x-request-id": "bad id <script>" }))).toMatch(/^tr_/);
    expect(requestIdFrom(new Headers())).toMatch(/^tr_/);
  });
});

describe("readiness", () => {
  it("reports unreachable without leaking error text", async () => {
    const db = { execute: async () => { throw new Error("connect ECONNREFUSED 10.0.0.5:5432 password=secret"); } } as never;
    const r = await checkReadiness(db, { expectedMigrations: 3 });
    expect(r).toEqual({ ready: false, checks: { database: "unreachable", migrations: "unknown" } });
    expect(JSON.stringify(r)).not.toContain("10.0.0.5");
  });
  it("times out a hanging database", async () => {
    const db = { execute: () => new Promise(() => undefined) } as never;
    const r = await checkReadiness(db, { timeoutMs: 50, expectedMigrations: 1 });
    expect(r.checks.database).toBe("timeout");
    expect(r.ready).toBe(false);
  });
  it("behind when fewer migrations are applied than shipped", async () => {
    const calls: number[] = [];
    const db = { execute: async () => { calls.push(1); return calls.length === 1 ? [{ "?column?": 1 }] : [{ n: 2 }]; } } as never;
    const r = await checkReadiness(db, { expectedMigrations: 5 });
    expect(r.ready).toBe(false);
    expect(r.checks.migrations).toBe("behind");
    expect(r.migrations).toEqual({ applied: 2, expected: 5 });
  });
});
