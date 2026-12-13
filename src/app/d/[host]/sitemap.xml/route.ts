import { headers } from "next/headers";
import { normalizeRequestHost } from "@/lib/hostname";
import { loadStoreByHost } from "@/components/storefront/load";
import { sitemapResponse } from "@/components/storefront/feeds";

export const dynamic = "force-dynamic";

function safeHost(raw: string): string {
  try {
    return normalizeRequestHost(decodeURIComponent(raw));
  } catch {
    return "";
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ host: string }> }) {
  const { host } = await params;
  const hostname = safeHost(host);
  const r = await loadStoreByHost(hostname);
  // A verified but non-canonical host (www alias, secondary domain) sends crawlers to the canonical origin.
  if (r?.kind === "redirect") return new Response(null, { status: 308, headers: { location: `${r.origin}/sitemap.xml`, "cache-control": "no-store" } });
  const hostMode = (await headers()).get("x-sf-mode") === "host";
  return sitemapResponse(r?.kind === "serve" ? r.store : null, request, hostMode ? "" : `/d/${hostname}`);
}
