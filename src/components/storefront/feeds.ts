import "server-only";
import { getDb } from "@/server/db/client";
import type { Store } from "@/server/db/schema";
import { listSitemapEntries, renderRobotsTxt, renderSitemapXml } from "@/server/modules/seo";
import { loadCanonicalBase } from "./load";

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" } });

/**
 * The public base for sitemap URLs. NEVER derived from the request: the Host header is attacker-controlled and
 * these responses are cached. Only the stored canonical address (platform address or an SSL-confirmed custom domain)
 * is used; if there is none the feed does not exist.
 */
async function originOf(store: Store): Promise<string | null> {
  return loadCanonicalBase(store);
}

/** Output depends on which store the Host resolves to, so caches must key on it. */
const VARY = { vary: "Host" };

/** sitemap.xml: only a published (active) store has one; lists published, indexable content only. */
export async function sitemapResponse(store: Store | null, _request: Request, _basePath: string): Promise<Response> {
  if (!store) return NOT_FOUND();
  const origin = await originOf(store);
  if (!origin) return NOT_FOUND();
  const entries = await listSitemapEntries(await getDb(), store, origin);
  if (!entries) return NOT_FOUND();
  return new Response(renderSitemapXml(entries), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300", ...VARY } });
}

/** robots.txt: a store that is not open disallows everything and reveals nothing. */
export async function robotsResponse(store: Store | null, _request: Request, basePath: string): Promise<Response> {
  if (!store) return NOT_FOUND();
  const open = store.status === "active";
  // With no canonical base the Sitemap line is left out rather than guessed from the request.
  const body = renderRobotsTxt({ open, origin: open ? ((await originOf(store)) ?? "") : "", basePath });
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300", ...VARY } });
}
