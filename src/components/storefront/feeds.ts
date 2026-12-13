import "server-only";
import { getDb } from "@/server/db/client";
import type { Store } from "@/server/db/schema";
import { listSitemapEntries, renderRobotsTxt, renderSitemapXml } from "@/server/modules/seo";
import { loadCanonicalBase } from "./load";

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" } });

async function originOf(store: Store, request: Request, basePath: string): Promise<string> {
  return (await loadCanonicalBase(store)) ?? `${new URL(request.url).origin}${basePath}`;
}

/** sitemap.xml: only a published (active) store has one; lists published, indexable content only. */
export async function sitemapResponse(store: Store | null, request: Request, basePath: string): Promise<Response> {
  if (!store) return NOT_FOUND();
  const entries = await listSitemapEntries(await getDb(), store, await originOf(store, request, basePath));
  if (!entries) return NOT_FOUND();
  return new Response(renderSitemapXml(entries), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" } });
}

/** robots.txt: a store that is not open disallows everything and reveals nothing. */
export async function robotsResponse(store: Store | null, request: Request, basePath: string): Promise<Response> {
  if (!store) return NOT_FOUND();
  const open = store.status === "active";
  const body = renderRobotsTxt({ open, origin: open ? await originOf(store, request, basePath) : "", basePath });
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
}
