/**
 * Outbound HTTP for store connectors (WooCommerce today, Shopify/custom later). Every request to a
 * merchant-supplied address goes through `safeGet`, which enforces:
 *  - https only (one exact host:port may be exempted for local e2e runs, see `insecureTestHostFromEnv`);
 *  - no credentials in the URL, only the default port (443) or 8443;
 *  - SSRF protection: the host is resolved first and EVERY resolved address must be public
 *    (no loopback, private, link-local/metadata, CGNAT, multicast, documentation, NAT64, 6to4, Teredo,
 *    unique-local or IPv4-mapped ranges). The connection is then pinned to the address that was
 *    checked, so a DNS answer that changes between check and connect (rebinding) cannot reach an
 *    internal address;
 *  - redirects are never followed (a 3xx is an error), so a public site cannot bounce us inward;
 *  - per-attempt timeout, response size cap, bounded retries with exponential backoff for
 *    network errors, timeouts, 429 and 5xx only.
 * Resolver, transport and sleep are injectable so tests never touch the network.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";

export type ResolvedAddress = { address: string; family: 4 | 6 };
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export interface TransportRequest {
  url: URL;
  /** Pre-validated address the connection must use. */
  address: string;
  family: 4 | 6;
  method: "GET";
  headers: Record<string, string>;
  timeoutMs: number;
  maxBytes: number;
}
export interface TransportResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export type HttpErrorCode =
  | "invalid_url"
  | "blocked_address"
  | "dns_failed"
  | "timeout"
  | "too_large"
  | "network"
  | "redirect"
  | "http_status";

export class ConnectorHttpError extends Error {
  constructor(
    readonly code: HttpErrorCode,
    message: string,
    readonly status?: number,
    readonly retryable = false,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "ConnectorHttpError";
  }
}

export interface SafeHttpOptions {
  resolver?: Resolver;
  transport?: Transport;
  sleep?: (ms: number) => Promise<void>;
  /** Exact "host:port" allowed over plain http to a loopback address (local e2e only). */
  insecureTestHost?: string | null;
  maxAttempts?: number;
  timeoutMs?: number;
  maxBytes?: number;
  backoffBaseMs?: number;
}

export const HTTP_DEFAULTS = {
  maxAttempts: 3,
  maxAttemptsCap: 5,
  timeoutMs: 10_000,
  maxBytes: 2 * 1024 * 1024,
  backoffBaseMs: 400,
  maxBackoffMs: 5_000,
} as const;

// Separate lists: Node's BlockList matches IPv4 addresses against IPv4-mapped IPv6 rules, so one shared list
// with "::ffff:0:0/96" would block every IPv4 address.
const blocked = new BlockList();
const blocked6 = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96], // IPv4-mapped
  ["::", 96], // IPv4-compatible (deprecated)
  ["64:ff9b::", 96], // NAT64
  ["64:ff9b:1::", 48],
  ["100::", 64], // discard
  ["2001::", 32], // Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local (deprecated)
  ["ff00::", 8], // multicast
] as const) {
  blocked6.addSubnet(net, prefix, "ipv6");
}

/** True only for globally routable unicast addresses. Anything unparseable counts as not public. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (address.includes("%")) return false; // zone ids only exist on link-local addresses
  try {
    if (family === 4) return !blocked.check(address, "ipv4");
    if (family === 6) return !blocked6.check(address, "ipv6");
  } catch {
    return false;
  }
  return false;
}

export const defaultResolver: Resolver = async (hostname) => {
  const rows = await dnsLookup(hostname, { all: true, verbatim: true });
  return rows.map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }));
};

/** Exempted e2e host (e.g. "127.0.0.1:4850"). Only read from CONNECTOR_INSECURE_TEST_HOST; see config.ts for the production gate. */
export function insecureTestHostFromEnv(env: Record<string, string | undefined> = process.env): string | null {
  const v = (env.CONNECTOR_INSECURE_TEST_HOST ?? "").trim().toLowerCase();
  return /^(127\.0\.0\.1|localhost):\d{2,5}$/.test(v) ? v : null;
}

const ALLOWED_PORTS = new Set(["", "443", "8443"]);

/** Validates a merchant-supplied URL before any network activity. Returns the parsed URL. */
export function assertSafeUrl(raw: string | URL, insecureTestHost?: string | null): URL {
  let url: URL;
  try {
    url = typeof raw === "string" ? new URL(raw) : new URL(raw.toString());
  } catch {
    throw new ConnectorHttpError("invalid_url", "The address is not a valid URL.");
  }
  if (url.username || url.password) throw new ConnectorHttpError("invalid_url", "The address must not contain a user name or password.");
  const hostPort = `${url.hostname}:${url.port || (url.protocol === "https:" ? "443" : "80")}`.toLowerCase();
  const exempt = !!insecureTestHost && url.protocol === "http:" && hostPort === insecureTestHost;
  if (!exempt) {
    if (url.protocol !== "https:") throw new ConnectorHttpError("invalid_url", "The address must start with https://.");
    if (!ALLOWED_PORTS.has(url.port)) throw new ConnectorHttpError("invalid_url", "Only the standard https port is supported.");
  }
  return url;
}

async function resolveSafe(url: URL, resolver: Resolver, insecureTestHost?: string | null): Promise<ResolvedAddress> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const hostPort = `${url.hostname}:${url.port || (url.protocol === "https:" ? "443" : "80")}`.toLowerCase();
  if (insecureTestHost && url.protocol === "http:" && hostPort === insecureTestHost) {
    // The e2e exemption is limited to loopback by construction (insecureTestHostFromEnv).
    return { address: "127.0.0.1", family: 4 };
  }
  const literal = isIP(host);
  if (literal) {
    if (!isPublicAddress(host)) throw new ConnectorHttpError("blocked_address", "This address points to a private or reserved network.");
    return { address: host, family: literal === 6 ? 6 : 4 };
  }
  let rows: ResolvedAddress[];
  try {
    rows = await resolver(host);
  } catch {
    throw new ConnectorHttpError("dns_failed", "The store address could not be found (DNS lookup failed).", undefined, true);
  }
  if (rows.length === 0) throw new ConnectorHttpError("dns_failed", "The store address could not be found (no DNS records).", undefined, true);
  // Every answer must be public: a mixed answer is a classic rebinding / split-horizon trick.
  if (rows.some((r) => !isPublicAddress(r.address))) {
    throw new ConnectorHttpError("blocked_address", "This address points to a private or reserved network.");
  }
  return rows[0]!;
}

export const nodeTransport: Transport = (req) =>
  new Promise<TransportResponse>((resolve, reject) => {
    const isHttps = req.url.protocol === "https:";
    const mod = isHttps ? https : http;
    const host = req.url.hostname.replace(/^\[|\]$/g, "");
    let settled = false;
    const done = (fn: () => void) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        fn();
      }
    };
    const r = mod.request(
      {
        protocol: req.url.protocol,
        host,
        port: req.url.port || (isHttps ? 443 : 80),
        path: `${req.url.pathname}${req.url.search}`,
        method: req.method,
        headers: req.headers,
        servername: isHttps && !isIP(host) ? host : undefined,
        // Pin the connection to the address that passed the SSRF check.
        lookup: ((_h: string, opts: { all?: boolean }, cb: (...a: unknown[]) => void) => {
          if (opts?.all) cb(null, [{ address: req.address, family: req.family }]);
          else cb(null, req.address, req.family);
        }) as never,
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (c: Buffer) => {
          total += c.length;
          if (total > req.maxBytes) {
            res.destroy();
            done(() => reject(new ConnectorHttpError("too_large", "The store sent a response larger than allowed.")));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : v;
          done(() => resolve({ status: res.statusCode ?? 0, headers, body: Buffer.concat(chunks) }));
        });
        res.on("error", () => done(() => reject(new ConnectorHttpError("network", "The connection to the store was interrupted.", undefined, true))));
      },
    );
    const timer = setTimeout(() => {
      r.destroy();
      done(() => reject(new ConnectorHttpError("timeout", "The store did not answer in time.", undefined, true)));
    }, req.timeoutMs);
    r.on("error", () => done(() => reject(new ConnectorHttpError("network", "Could not connect to the store.", undefined, true))));
    r.end();
  });

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function retryAfter(headers: Record<string, string>): number | undefined {
  const v = headers["retry-after"];
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n * 1000 : undefined;
}

/**
 * GET with SSRF guard, no redirects, timeout, size cap and bounded retries. Returns any 2xx/4xx response
 * (callers map 4xx); throws ConnectorHttpError for blocked/invalid targets, redirects, exhausted retries.
 */
export async function safeGet(rawUrl: string | URL, headers: Record<string, string>, opts: SafeHttpOptions = {}): Promise<TransportResponse> {
  const url = assertSafeUrl(rawUrl, opts.insecureTestHost);
  const resolver = opts.resolver ?? defaultResolver;
  const transport = opts.transport ?? nodeTransport;
  const sleep = opts.sleep ?? sleepReal;
  const maxAttempts = Math.min(Math.max(Math.trunc(opts.maxAttempts ?? HTTP_DEFAULTS.maxAttempts), 1), HTTP_DEFAULTS.maxAttemptsCap);
  const timeoutMs = Math.min(Math.max(opts.timeoutMs ?? HTTP_DEFAULTS.timeoutMs, 100), 30_000);
  const maxBytes = Math.min(Math.max(opts.maxBytes ?? HTTP_DEFAULTS.maxBytes, 1024), 8 * 1024 * 1024);
  const base = opts.backoffBaseMs ?? HTTP_DEFAULTS.backoffBaseMs;

  let lastError: ConnectorHttpError | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      // Re-resolve and re-check on every attempt: a retry never reuses a stale (or rebound) answer.
      const target = await resolveSafe(url, resolver, opts.insecureTestHost);
      const res = await transport({ url, address: target.address, family: target.family, method: "GET", headers, timeoutMs, maxBytes });
      if (res.body.length > maxBytes) throw new ConnectorHttpError("too_large", "The store sent a response larger than allowed.");
      if (res.status >= 300 && res.status < 400) {
        throw new ConnectorHttpError("redirect", "The store answered with a redirect. Enter the final https address of the store.", res.status);
      }
      if (res.status === 429 || res.status >= 500) {
        throw new ConnectorHttpError("http_status", `The store answered with error ${res.status}.`, res.status, true, retryAfter(res.headers));
      }
      return res;
    } catch (e) {
      const err = e instanceof ConnectorHttpError ? e : new ConnectorHttpError("network", "Could not connect to the store.", undefined, true);
      lastError = err;
      if (!err.retryable || attempt === maxAttempts) throw err;
      const backoff = Math.min(err.retryAfterMs ?? base * 2 ** (attempt - 1), HTTP_DEFAULTS.maxBackoffMs);
      await sleep(backoff);
    }
  }
  throw lastError ?? new ConnectorHttpError("network", "Could not connect to the store.");
}
