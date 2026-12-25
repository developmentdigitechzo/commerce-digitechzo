/**
 * Pure builders for the response security headers (no I/O, no Next imports, unit-testable).
 * Applied per request by `src/proxy.ts`, because the CSP carries a per-request nonce and HSTS is
 * controlled by a runtime env flag (next.config headers are frozen at build time).
 */

export interface CspOptions {
  /** Per-request random nonce (base64). Next.js stamps it on its own inline scripts. */
  nonce: string;
  /** Development needs eval for React refresh; production never gets 'unsafe-eval'. */
  dev?: boolean;
  /**
   * Allow the page to be framed by pages of the SAME origin only. Used for the authenticated storefront preview,
   * which the homepage designer shows inside the merchant app. Every other response keeps `frame-ancestors 'none'`.
   */
  frameSelf?: boolean;
}

/** Builds the Content-Security-Policy. No third-party origins are allowed anywhere. */
export function buildCsp({ nonce, dev = false, frameSelf = false }: CspOptions): string {
  const directives: string[] = [
    "default-src 'self'",
    // Next's chunks are same-origin files ('self'); its inline bootstrap scripts carry the nonce.
    // No 'strict-dynamic': it would also trust inline scripts created by any script that runs.
    `script-src 'self' 'nonce-${nonce}'${dev ? " 'unsafe-eval'" : ""}`,
    // Stylesheets are same-origin files. Inline style="" attributes (storefront theme variables)
    // are allowed separately; <style> elements are not.
    `style-src 'self'${dev ? " 'unsafe-inline'" : ""}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Neither the merchant app nor storefronts may be framed (clickjacking).
    frameSelf ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
  ];
  if (!dev) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

/** 128-bit random nonce, base64. Uses Web Crypto so it works in the Next proxy runtime. */
export function newCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export const HSTS_VALUE = "max-age=31536000; includeSubDomains";

export interface StaticHeaderOptions {
  /** HSTS_ENABLED=true. Only set when the site is served over HTTPS for good (browsers cache it a year). */
  hsts: boolean;
}

/** Headers that do not depend on the request. */
export function staticSecurityHeaders({ hsts }: StaticHeaderOptions): Record<string, string> {
  const h: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-DNS-Prefetch-Control": "off",
  };
  if (hsts) h["Strict-Transport-Security"] = HSTS_VALUE;
  return h;
}
