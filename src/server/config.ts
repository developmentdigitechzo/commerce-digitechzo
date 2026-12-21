import { z } from "zod";
import { parseTotpKey } from "@/server/platform/secret-box";
import { parseCredentialsKey } from "@/server/security/secret-box";

/**
 * Validated runtime configuration. Pure `loadConfig(env)` so it is unit-testable; `getConfig()` caches
 * the result for the process. In production a bad or missing required value fails fast at startup
 * (src/instrumentation.ts) with a message that names the variable and the rule but NEVER the value.
 * In development everything has a safe default.
 */

const flag = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim().toLowerCase() === "true");

const rawSchema = z.object({
  NODE_ENV: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  PGLITE_DIR: z.string().optional(),
  ALLOW_EMBEDDED_DB: flag,
  APP_URL: z.string().optional(),
  STORE_ROOT_DOMAIN: z.string().optional(),
  STORE_DOMAIN_TARGET: z.string().optional(),
  TRUST_FORWARDED_HOST: flag,
  HSTS_ENABLED: flag,
  WORKER_ROUTE_ENABLED: flag,
  PLATFORM_ADMIN_ENABLED: flag,
  /** OBSOLETE since BL-PLT-23 (two-step sign-in is always on). Still accepted so old env files do not break; ignored. */
  PLATFORM_ADMIN_ALLOW_NO_2FA: flag,
  PLATFORM_TOTP_KEY: z.string().optional(),
  WORKER_SECRET: z.string().optional(),
  RATE_LIMIT_STORE: z.string().optional(),
  LOG_LEVEL: z.string().optional(),
  INTEGRATION_CREDENTIALS_KEY: z.string().optional(),
  CONNECTOR_INSECURE_TEST_HOST: z.string().optional(),
});

export interface AppConfig {
  env: "development" | "test" | "production";
  isProduction: boolean;
  databaseUrl: string | null;
  usesEmbeddedDb: boolean;
  appUrl: string | null;
  storeRootDomain: string | null;
  trustForwardedHost: boolean;
  hstsEnabled: boolean;
  workerRouteEnabled: boolean;
  /** Platform super-admin portal. Off unless PLATFORM_ADMIN_ENABLED=true (fails closed; never required). */
  platformAdminEnabled: boolean;
  workerSecret: string | null;
  rateLimitStore: "memory" | "database";
  logLevel: "debug" | "info" | "warn" | "error";
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration (${problems.length} problem${problems.length === 1 ? "" : "s"}):\n- ${problems.join("\n- ")}`);
    this.name = "ConfigError";
  }
}

const HOST_RE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/;

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const raw = rawSchema.parse(env);
  const problems: string[] = [];
  const nodeEnv = raw.NODE_ENV === "production" ? "production" : raw.NODE_ENV === "test" ? "test" : "development";
  const prod = nodeEnv === "production";

  const databaseUrl = raw.DATABASE_URL?.trim() || null;
  if (databaseUrl && !/^postgres(ql)?:\/\/[^\s]+$/.test(databaseUrl)) {
    problems.push("DATABASE_URL must start with postgres:// or postgresql:// (value hidden).");
  }
  if (prod && !databaseUrl && !raw.ALLOW_EMBEDDED_DB) {
    problems.push("DATABASE_URL is required in production. (The embedded PGlite database is for development; set ALLOW_EMBEDDED_DB=true only for a single-process trial.)");
  }

  const appUrl = raw.APP_URL?.trim().replace(/\/+$/, "") || null;
  if (appUrl) {
    try {
      const u = new URL(appUrl);
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("scheme");
      if (prod && u.protocol !== "https:" && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) {
        problems.push("APP_URL must use https:// in production.");
      }
    } catch {
      problems.push("APP_URL must be a full URL such as https://app.example.com (value hidden).");
    }
  } else if (prod) {
    problems.push("APP_URL is required in production (public base URL of the app).");
  }

  const storeRootDomain = raw.STORE_ROOT_DOMAIN?.trim().toLowerCase() || null;
  if (storeRootDomain && !HOST_RE.test(storeRootDomain)) {
    problems.push("STORE_ROOT_DOMAIN must be a bare host such as shops.example.com (optional :port, no scheme or path).");
  }
  if (prod && !storeRootDomain) {
    problems.push("STORE_ROOT_DOMAIN is required in production (storefronts are served at <store>.<STORE_ROOT_DOMAIN>).");
  }

  // Custom domains: without a valid APP_URL host the proxy cannot tell the merchant app from a store domain.
  if (raw.STORE_DOMAIN_TARGET?.trim()) {
    let appHostOk = false;
    try {
      appHostOk = Boolean(appUrl && new URL(appUrl).hostname);
    } catch {
      appHostOk = false;
    }
    if (!appHostOk && prod) {
      problems.push("STORE_DOMAIN_TARGET is set but APP_URL is missing or invalid: custom-domain routing needs the app's own host so the merchant app is never treated as a store domain.");
    }
  }

  const workerSecret = raw.WORKER_SECRET?.trim() || null;
  if (raw.WORKER_ROUTE_ENABLED) {
    if (!workerSecret) problems.push("WORKER_SECRET is required when WORKER_ROUTE_ENABLED=true.");
    else if (workerSecret.length < 32) problems.push("WORKER_SECRET must be at least 32 characters (value hidden).");
  }

  const store = (raw.RATE_LIMIT_STORE ?? "memory").trim().toLowerCase();
  if (store !== "memory" && store !== "database") problems.push("RATE_LIMIT_STORE must be 'memory' or 'database'.");
  if (store === "database" && !databaseUrl && !raw.ALLOW_EMBEDDED_DB && prod) {
    problems.push("RATE_LIMIT_STORE=database needs a shared DATABASE_URL.");
  }

  // Staff two-step sign-in (BL-PLT-23) is always on. Its secrets are encrypted with PLATFORM_TOTP_KEY.
  const totpKeyRaw = raw.PLATFORM_TOTP_KEY?.trim() ?? "";
  if (totpKeyRaw && !parseTotpKey(totpKeyRaw)) {
    problems.push("PLATFORM_TOTP_KEY must be 32 random bytes in standard base64, e.g. from `openssl rand -base64 32` (value hidden).");
  }
  if (prod && raw.PLATFORM_ADMIN_ENABLED && !totpKeyRaw) {
    problems.push(
      "PLATFORM_TOTP_KEY is required when PLATFORM_ADMIN_ENABLED=true in production (it encrypts staff two-step secrets). Generate one with `openssl rand -base64 32` and keep it in your secret store. PLATFORM_ADMIN_ALLOW_NO_2FA is obsolete and no longer has any effect.",
    );
  }

  const level = (raw.LOG_LEVEL ?? (prod ? "info" : "debug")).trim().toLowerCase();
  if (!["debug", "info", "warn", "error"].includes(level)) problems.push("LOG_LEVEL must be debug, info, warn or error.");

  if (raw.HSTS_ENABLED && appUrl && appUrl.startsWith("http://") && !/localhost|127\.0\.0\.1/.test(appUrl)) {
    problems.push("HSTS_ENABLED=true requires APP_URL to use https://.");
  }

  // Store connectors (WooCommerce): credentials are AES-256-GCM encrypted with this key. Optional at start-up (no
  // connector may be in use); when set it must be valid, and in production saving credentials without it fails closed.
  if (raw.INTEGRATION_CREDENTIALS_KEY?.trim() && !parseCredentialsKey(raw.INTEGRATION_CREDENTIALS_KEY)) {
    problems.push("INTEGRATION_CREDENTIALS_KEY must be 32 random bytes encoded as base64 (value hidden).");
  }
  // Plain-http exemption for ONE loopback host, used only by the local e2e fake WooCommerce server.
  if (raw.CONNECTOR_INSECURE_TEST_HOST?.trim() && prod && !raw.ALLOW_EMBEDDED_DB) {
    problems.push("CONNECTOR_INSECURE_TEST_HOST is for local end-to-end tests only and is refused on a production database.");
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    env: nodeEnv,
    isProduction: prod,
    databaseUrl,
    usesEmbeddedDb: !databaseUrl,
    appUrl,
    storeRootDomain,
    trustForwardedHost: raw.TRUST_FORWARDED_HOST,
    hstsEnabled: raw.HSTS_ENABLED,
    workerRouteEnabled: raw.WORKER_ROUTE_ENABLED,
    platformAdminEnabled: raw.PLATFORM_ADMIN_ENABLED,
    workerSecret,
    rateLimitStore: store as "memory" | "database",
    logLevel: level as AppConfig["logLevel"],
  };
}

let cached: AppConfig | undefined;

/** Process-wide config. Throws ConfigError on invalid values. */
export function getConfig(): AppConfig {
  cached ??= loadConfig(process.env);
  return cached;
}

/** Test helper. */
export function resetConfigCache(): void {
  cached = undefined;
}
