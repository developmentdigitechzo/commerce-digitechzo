import { NextResponse, type NextRequest } from "next/server";
import { decideStorefrontRoute, type RoutingConfig } from "@/lib/storefront-routing";

/**
 * Storefront host routing (T2). Maps `<slug>.<STORE_ROOT_DOMAIN>` onto the internal `/s/<slug>` tree.
 * Platform hosts, /api, /_next pass through untouched. Path mode (`/s/<slug>`) needs no proxy work.
 *
 * Headers `x-sf-mode` and `x-sf-chrome` are internal signals; any value sent by a client is stripped here.
 */
function routingConfig(): RoutingConfig {
  return {
    rootDomain: process.env.STORE_ROOT_DOMAIN ?? "",
    allowLocalhostFallback: process.env.NODE_ENV !== "production",
    trustForwardedHost: process.env.TRUST_FORWARDED_HOST === "true",
  };
}

const PREVIEW_PATH = /^\/app\/stores\/[^/]+\/preview(?:\/|$)/;

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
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
    return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" } });
  }
  if (decision.action === "rewrite") {
    headers.set("x-sf-mode", "host");
    const url = request.nextUrl.clone();
    url.pathname = decision.pathname;
    return NextResponse.rewrite(url, { request: { headers } });
  }
  // The authenticated storefront preview renders full-bleed (no admin chrome).
  if (PREVIEW_PATH.test(pathname)) headers.set("x-sf-chrome", "none");
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Everything except static assets; the decision function handles /_next and /api for store hosts.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
