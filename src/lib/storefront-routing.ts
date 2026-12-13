/**
 * Pure routing decisions for the public storefront (no I/O, no Next imports, so it is unit-testable).
 *
 * Host mode:  `<slug>.<STORE_ROOT_DOMAIN>`  -> internal `/s/<slug>/...`
 * Path mode:  `/s/<slug>/...` on any host (always on; works locally without DNS).
 *
 * Why `/s` and not `/_s`: Next.js treats folders starting with an underscore as private (not routable).
 * The slug is the ONLY identity input. Tenant and store ids are never read from the URL.
 */
import { RESERVED_SLUGS, isValidSlug } from "@/server/modules/store-slug";

export interface ParsedHost {
  hostname: string;
  port: string | null;
}

/**
 * Strict Host header parse: lowercase, one optional numeric port, DNS-ish characters only.
 * Returns null for anything else (IPv6 literals, userinfo, whitespace, empty labels, over-long values).
 */
export function parseHost(raw: string | null | undefined): ParsedHost | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (value.length === 0 || value.length > 260) return null;
  const m = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(value);
  if (!m) return null;
  let hostname = m[1]!;
  if (hostname.endsWith(".")) hostname = hostname.slice(0, -1);
  if (hostname.length === 0 || hostname.length > 253) return null;
  const labels = hostname.split(".");
  if (labels.some((l) => l.length === 0 || l.length > 63 || l.startsWith("-") || l.endsWith("-"))) return null;
  const port = m[2] ?? null;
  if (port !== null && Number(port) > 65535) return null;
  return { hostname, port };
}

export interface RoutingConfig {
  /** STORE_ROOT_DOMAIN, e.g. "shops.example.com" or "localhost:3000". Empty = host mode off. */
  rootDomain: string;
  /** Dev convenience: when true and rootDomain is empty, `<slug>.localhost` (any port) is treated as host mode. */
  allowLocalhostFallback: boolean;
  /** Only when the operator has explicitly set TRUST_FORWARDED_HOST=true. */
  trustForwardedHost: boolean;
  /**
   * Custom domains: hosts that are neither the platform root, its subdomains nor `platformHosts` are sent to
   * `/d/<host>` where the database decides (verified domain or 404). Off unless the operator set STORE_DOMAIN_TARGET.
   */
  customDomains?: { enabled: boolean; platformHosts: string[] };
}

/**
 * Custom-domain routing switch, derived from the environment. Fails CLOSED: it is on only when the operator set
 * STORE_DOMAIN_TARGET AND APP_URL names a valid host, because that host is what keeps the merchant app itself
 * out of the `/d/<host>` rewrite. Without it every dotted host (the app included) would be treated as a store.
 */
export function customDomainRouting(env: Record<string, string | undefined>): { enabled: boolean; platformHosts: string[]; warning: string | null } {
  if (!(env.STORE_DOMAIN_TARGET ?? "").trim()) return { enabled: false, platformHosts: [], warning: null };
  let host = "";
  try {
    const u = new URL(env.APP_URL ?? "");
    if (u.protocol === "http:" || u.protocol === "https:") host = u.hostname.toLowerCase();
  } catch {
    host = "";
  }
  if (!host) {
    return {
      enabled: false,
      platformHosts: [],
      warning: "STORE_DOMAIN_TARGET is set but APP_URL is missing or not a valid URL, so custom-domain routing is OFF. Set APP_URL (for example https://app.example.com) to enable it.",
    };
  }
  return { enabled: true, platformHosts: [host], warning: null };
}

export type RouteDecision =
  | { action: "pass" }
  | { action: "rewrite"; pathname: string; slug: string }
  | { action: "rewrite_custom"; pathname: string; hostname: string }
  | { action: "notfound" };

/** Paths that are never rewritten, even on a store host (assets and framework internals). */
const HOST_PASSTHROUGH = /^\/(?:_next(?:\/|$)|api(?:\/|$)|favicon\.ico$)/;

export interface RouteInput {
  host: string | null | undefined;
  forwardedHost?: string | null;
  pathname: string;
}

/** Picks the Host to evaluate. X-Forwarded-Host is ignored unless `trustForwardedHost` is set. */
export function effectiveHost(input: RouteInput, cfg: RoutingConfig): ParsedHost | null {
  if (cfg.trustForwardedHost && input.forwardedHost) {
    const first = input.forwardedHost.split(",")[0];
    const parsed = parseHost(first);
    if (parsed) return parsed;
  }
  return parseHost(input.host);
}

function rootOf(cfg: RoutingConfig): ParsedHost | null {
  if (cfg.rootDomain.trim()) return parseHost(cfg.rootDomain);
  return cfg.allowLocalhostFallback ? { hostname: "localhost", port: null } : null;
}

/** Returns the store label if `host` is `<label>.<root>`; "platform" for root/other hosts; "invalid" for deeper or malformed names. */
export function classifyHost(host: ParsedHost | null, cfg: RoutingConfig): { kind: "platform" } | { kind: "store"; label: string } | { kind: "invalid" } {
  const root = rootOf(cfg);
  if (!root || !host) return { kind: "platform" };
  // If the root names a port, only that port is a storefront host.
  if (root.port !== null && host.port !== root.port) return { kind: "platform" };
  if (host.hostname === root.hostname) return { kind: "platform" };
  const suffix = `.${root.hostname}`;
  if (!host.hostname.endsWith(suffix)) return { kind: "platform" };
  const label = host.hostname.slice(0, -suffix.length);
  if (label.includes(".")) return { kind: "invalid" };
  if (RESERVED_SLUGS.has(label)) return { kind: "platform" }; // www, app, api, ...
  if (!isValidSlug(label)) return { kind: "invalid" };
  return { kind: "store", label };
}

/** True for a dotted, non-IP hostname that is not the platform itself: a candidate custom domain. */
export function isCustomDomainCandidate(host: ParsedHost | null, cfg: RoutingConfig): host is ParsedHost {
  if (!host || !cfg.customDomains?.enabled) return false;
  const h = host.hostname;
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h === "localhost" || h.endsWith(".localhost")) return false;
  const root = rootOf(cfg);
  if (root && (h === root.hostname || h.endsWith(`.${root.hostname}`))) return false;
  return !cfg.customDomains.platformHosts.map((x) => x.toLowerCase()).includes(h);
}

export function decideStorefrontRoute(input: RouteInput, cfg: RoutingConfig): RouteDecision {
  const host = effectiveHost(input, cfg);
  const cls = classifyHost(host, cfg);
  if (cls.kind === "platform") {
    if (isCustomDomainCandidate(host, cfg) && !HOST_PASSTHROUGH.test(input.pathname)) {
      return { action: "rewrite_custom", pathname: `/d/${host.hostname}${input.pathname === "/" ? "" : input.pathname}`, hostname: host.hostname };
    }
    return { action: "pass" };
  }
  if (cls.kind === "invalid") return { action: "notfound" };
  if (HOST_PASSTHROUGH.test(input.pathname)) return { action: "pass" };
  const rest = input.pathname === "/" ? "" : input.pathname;
  return { action: "rewrite", pathname: `/s/${cls.label}${rest}`, slug: cls.label };
}

/** Public origin of a store for canonical URLs: host form when host mode is configured, else null. */
export function storeOrigin(slug: string, rootDomain: string): string | null {
  const root = parseHost(rootDomain);
  if (!root) return null;
  const proto = root.hostname === "localhost" ? "http" : "https";
  return `${proto}://${slug}.${root.hostname}${root.port ? `:${root.port}` : ""}`;
}

/** Slug segment of a `/s/<slug>` URL is validated before any database lookup. */
export function isLookupSlug(slug: string): boolean {
  return isValidSlug(slug);
}
