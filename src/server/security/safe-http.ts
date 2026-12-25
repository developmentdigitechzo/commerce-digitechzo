/**
 * Outbound HTTPS for merchant-configured endpoints (custom AI base URLs). Defends against SSRF:
 *  - https only, no credentials in the URL, no unusual ports unless explicitly https default or given;
 *  - the host is resolved FIRST and every address must be public (no loopback, private, link-local,
 *    carrier-grade NAT, cloud metadata, multicast or reserved ranges, IPv4 or IPv6);
 *  - the connection is pinned to the checked address (no second DNS lookup, so no DNS rebinding);
 *  - redirects are never followed (a 3xx is returned to the caller as a refusal);
 *  - hard timeout and response size cap.
 * Resolver and transport are injectable for tests and for environments that must use an egress proxy.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import https from "node:https";
import net from "node:net";

export type SafeHttpFailure = "invalid_url" | "blocked_address" | "dns_failed" | "redirect" | "timeout" | "too_large" | "network";

export class SafeHttpError extends Error {
  constructor(
    public readonly reason: SafeHttpFailure,
    message: string,
  ) {
    super(message);
    this.name = "SafeHttpError";
  }
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export interface TransportRequest {
  url: URL;
  /** Checked public address to connect to. */
  pinned: ResolvedAddress;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  maxBytes: number;
  signal?: AbortSignal;
}
export interface TransportResponse {
  status: number;
  body: string;
  location?: string;
}
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export interface SafeHttpDeps {
  resolve?: Resolver;
  transport?: Transport;
}

function ipv4Blocked(a: string): boolean {
  const p = a.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [x, y] = p as [number, number, number, number];
  return (
    x === 0 || // "this network"
    x === 10 ||
    x === 127 ||
    (x === 100 && y >= 64 && y <= 127) || // carrier-grade NAT
    (x === 169 && y === 254) || // link-local, cloud metadata 169.254.169.254
    (x === 172 && y >= 16 && y <= 31) ||
    (x === 192 && y === 168) ||
    (x === 192 && y === 0) || // 192.0.0.0/24 and 192.0.2.0/24 (documentation)
    (x === 198 && (y === 18 || y === 19)) || // benchmarking
    (x === 198 && y === 51) ||
    (x === 203 && y === 0) ||
    x >= 224 // multicast and reserved
  );
}

/** True when the address must never be contacted from the server on a merchant's behalf. */
export function isBlockedAddress(address: string): boolean {
  const a = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const v = net.isIP(a);
  if (v === 4) return ipv4Blocked(a);
  if (v !== 6) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a) ?? /^64:ff9b::(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return ipv4Blocked(mapped[1]!);
  if (a.startsWith("::ffff:") || a.startsWith("64:ff9b:")) return true; // hex-form mapped addresses: refuse rather than decode
  if (a === "::" || a === "::1") return true;
  const first = parseInt(a.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // unique local fc00::/7
    (first & 0xffc0) === 0xfe80 || // link-local fe80::/10
    (first & 0xff00) === 0xff00 || // multicast
    first === 0x2001 && /^2001:(0?db8|0{0,4}):/.test(a) // documentation / Teredo
  );
}

/** Validates a merchant-supplied base URL without touching the network. Returns the parsed URL. */
export function parseSafeUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new SafeHttpError("invalid_url", "Enter a full address starting with https://");
  }
  if (url.protocol !== "https:") throw new SafeHttpError("invalid_url", "The address must start with https://");
  if (url.username || url.password) throw new SafeHttpError("invalid_url", "The address must not contain a user name or password.");
  if (url.hash) throw new SafeHttpError("invalid_url", "The address must not contain a # part.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host) throw new SafeHttpError("invalid_url", "The address has no host name.");
  if (net.isIP(host) && isBlockedAddress(host)) throw new SafeHttpError("blocked_address", "That address is private or reserved and cannot be used.");
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home\.arpa)$/i.test(host)) {
    throw new SafeHttpError("blocked_address", "That address is private or reserved and cannot be used.");
  }
  return url;
}

export const systemResolver: Resolver = async (hostname) => {
  const rows = await dnsLookup(hostname, { all: true, verbatim: true });
  return rows.map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }));
};

/** Direct HTTPS with the socket pinned to the checked address. Never follows redirects. */
export const pinnedTransport: Transport = (req) =>
  new Promise<TransportResponse>((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const r = https.request(
      {
        protocol: "https:",
        host: req.url.hostname.replace(/^\[|\]$/g, ""),
        servername: net.isIP(req.url.hostname.replace(/^\[|\]$/g, "")) ? undefined : req.url.hostname,
        port: req.url.port || 443,
        path: `${req.url.pathname}${req.url.search}`,
        method: "POST",
        headers: { ...req.headers, "content-length": String(Buffer.byteLength(req.body)) },
        // Pin: whatever name is asked for, connect only to the address we already checked.
        lookup: (_h, _o, cb) => (cb as (e: Error | null, a: string, f: number) => void)(null, req.pinned.address, req.pinned.family),
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > req.maxBytes) {
            r.destroy();
            done(() => reject(new SafeHttpError("too_large", "The response was larger than allowed.")));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => done(() => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8"), location: res.headers.location })));
        res.on("error", () => done(() => reject(new SafeHttpError("network", "The connection failed."))));
      },
    );
    const timer = setTimeout(() => {
      r.destroy();
      done(() => reject(new SafeHttpError("timeout", "The request timed out.")));
    }, req.timeoutMs);
    req.signal?.addEventListener("abort", () => {
      r.destroy();
      done(() => reject(new SafeHttpError("timeout", "The request was aborted.")));
    });
    r.on("error", () => done(() => reject(new SafeHttpError("network", "The connection failed."))));
    r.end(req.body);
  });

export interface SafePostOptions {
  headers: Record<string, string>;
  body: unknown;
  timeoutMs?: number;
  maxBytes?: number;
  signal?: AbortSignal;
}

/** POSTs JSON to a checked public HTTPS address. Returns status + raw body; never follows redirects. */
export async function safePostJson(rawUrl: string, opts: SafePostOptions, deps: SafeHttpDeps = {}): Promise<{ status: number; body: string }> {
  const url = parseSafeUrl(rawUrl);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: ResolvedAddress[];
  if (net.isIP(host)) {
    addresses = [{ address: host, family: net.isIP(host) === 6 ? 6 : 4 }];
  } else {
    try {
      addresses = await (deps.resolve ?? systemResolver)(host);
    } catch {
      throw new SafeHttpError("dns_failed", "The host name could not be found.");
    }
  }
  if (addresses.length === 0) throw new SafeHttpError("dns_failed", "The host name could not be found.");
  // Every address must be public: a name that also resolves to an internal address is refused outright.
  if (addresses.some((a) => isBlockedAddress(a.address))) throw new SafeHttpError("blocked_address", "That address is private or reserved and cannot be used.");
  const res = await (deps.transport ?? pinnedTransport)({
    url,
    pinned: addresses[0]!,
    headers: { "content-type": "application/json", accept: "application/json", ...opts.headers },
    body: JSON.stringify(opts.body),
    timeoutMs: opts.timeoutMs ?? 20_000,
    maxBytes: opts.maxBytes ?? 1_000_000,
    signal: opts.signal,
  });
  if (res.status >= 300 && res.status < 400) throw new SafeHttpError("redirect", "The server answered with a redirect, which is not followed.");
  if (res.body.length > (opts.maxBytes ?? 1_000_000)) throw new SafeHttpError("too_large", "The response was larger than allowed.");
  return { status: res.status, body: res.body };
}

/**
 * For callers that must keep using `fetch` (multipart bodies, provider SDK-like clients): checks that the URL is a
 * public https address AND that every address its name resolves to is public. Not pinned, so it narrows but does not
 * remove DNS-rebinding; prefer `safePostJson` where the body is JSON. Skipped under Vitest, which has no network.
 */
export async function assertPublicEndpoint(rawUrl: string, deps: SafeHttpDeps = {}): Promise<URL> {
  const url = parseSafeUrl(rawUrl);
  if (process.env.VITEST && !deps.resolve) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return url;
  let addresses: ResolvedAddress[];
  try {
    addresses = await (deps.resolve ?? systemResolver)(host);
  } catch {
    throw new SafeHttpError("dns_failed", "The host name could not be found.");
  }
  if (addresses.length === 0) throw new SafeHttpError("dns_failed", "The host name could not be found.");
  if (addresses.some((a) => isBlockedAddress(a.address))) throw new SafeHttpError("blocked_address", "That address is private or reserved and cannot be used.");
  return url;
}

/** Reads a fetch Response body as JSON, stopping at `maxBytes` even when no content-length was sent. */
export async function readJsonCapped(res: Response, maxBytes: number): Promise<unknown> {
  const reader = res.body?.getReader();
  if (!reader) throw new SafeHttpError("network", "Empty response.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new SafeHttpError("too_large", "The response was larger than allowed.");
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
