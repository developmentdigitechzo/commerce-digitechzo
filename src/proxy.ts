import { NextResponse, type NextRequest } from "next/server";
import { customDomainRouting, decideStorefrontRoute, type RoutingConfig } from "@/lib/storefront-routing";
import { isPlatformEnabled, isPlatformPath } from "@/lib/platform-flag";
import { buildCsp, newCspNonce, staticSecurityHeaders } from "@/lib/security-headers";

/**
 * Storefront host routing (T2). Maps `<slug>.<STORE_ROOT_DOMAIN>` onto the internal `/s/<slug>` tree.
 * Platform hosts, /api, /_next pass through untouched. Path mode (`/s/<slug>`) needs no proxy work.
 *
 * Headers `x-sf-mode` and `x-sf-chrome` are internal signals; any value sent by a client is stripped here.
 */
let warned = false;

function routingConfig(): RoutingConfig {
  // Custom-domain serving is on only when the operator configured the DNS target AND the app host is known (fail closed).
  const custom = customDomainRouting(process.env);
  if (custom.warning && !warned) {
    warned = true;
    console.warn(`[routing] ${custom.warning}`);
  }
  return {
    rootDomain: process.env.STORE_ROOT_DOMAIN ?? "",
    allowLocalhostFallback: process.env.NODE_ENV !== "production",
    trustForwardedHost: process.env.TRUST_FORWARDED_HOST === "true",
    customDomains: { enabled: custom.enabled, platformHosts: custom.platformHosts },
  };
}

const PREVIEW_PATH = /^\/app\/stores\/[^/]+\/preview(?:\/|$)/;

/** Adds CSP (per-request nonce) and the static security headers to any response. */
function withSecurity(res: NextResponse, csp: string, frameSelf = false): NextResponse {
  res.headers.set("Content-Security-Policy", csp);
  const hsts = process.env.HSTS_ENABLED === "true";
  for (const [k, v] of Object.entries(staticSecurityHeaders({ hsts }))) res.headers.set(k, v);
  // Only the authenticated preview may be framed, and only by the same origin (the homepage designer).
  if (frameSelf) res.headers.set("X-Frame-Options", "SAMEORIGIN");
  return res;
}

export function proxy(request: NextRequest) {
  const nonce = newCspNonce();
  const dev = process.env.NODE_ENV !== "production";
  const csp = buildCsp({ nonce, dev });
  const headers = new Headers(request.headers);
  // Next.js reads the nonce from the request's CSP header and stamps it on its own scripts.
  headers.set("content-security-policy", csp);
  headers.set("x-nonce", nonce);
  // Lets the sign-in redirect remember the page (server/auth/session.ts). Always overwritten, so clients cannot set it.
  headers.set("x-dtz-path", request.nextUrl.pathname + request.nextUrl.search.replace(/[?&]_rsc=[^&]*/, ""));
  headers.delete("x-sf-mode");
  headers.delete("x-sf-chrome");

  const { pathname } = request.nextUrl;
  // A malformed percent-escape would make Next fail while decoding a dynamic segment (HTTP 500). It is just a missing page.
  try {
    decodeURIComponent(pathname);
  } catch {
    return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" } });
  }
  const decision = decideStorefrontRoute(
    { host: request.headers.get("host"), forwardedHost: request.headers.get("x-forwarded-host"), pathname },
    routingConfig(),
  );

  if (decision.action === "notfound") {
    return withSecurity(
      new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" } }),
      csp,
    );
  }
  if (decision.action === "rewrite_custom") {
    headers.set("x-sf-mode", "host");
    const url = request.nextUrl.clone();
    url.pathname = decision.pathname;
    return withSecurity(NextResponse.rewrite(url, { request: { headers } }), csp);
  }
  if (decision.action === "rewrite") {
    headers.set("x-sf-mode", "host");
    const url = request.nextUrl.clone();
    url.pathname = decision.pathname;
    return withSecurity(NextResponse.rewrite(url, { request: { headers } }), csp);
  }
  // Platform super-admin portal: fails closed. Only reached on a platform host ("pass"): on a store host the same
  // path was already rewritten to /s/<slug>/..., so it can never open the portal there.
  if (isPlatformPath(pathname) && !isPlatformEnabled()) {
    return withSecurity(
      new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" } }),
      csp,
    );
  }
  // The authenticated storefront preview renders full-bleed (no admin chrome).
  if (PREVIEW_PATH.test(pathname)) {
    headers.set("x-sf-chrome", "none");
    // The preview may be framed by the merchant app (same origin only) so the designer can show a phone-width preview.
    const framed = buildCsp({ nonce, dev, frameSelf: true });
    headers.set("content-security-policy", framed);
    return withSecurity(NextResponse.next({ request: { headers } }), framed, true);
  }
  return withSecurity(NextResponse.next({ request: { headers } }), csp);
}

export const config = {
  // Everything except static assets; the decision function handles /_next and /api for store hosts.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
