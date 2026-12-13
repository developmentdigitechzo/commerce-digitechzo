import { headers } from "next/headers";
import { loadStoreByHost } from "@/components/storefront/load";
import { sitemapResponse } from "@/components/storefront/feeds";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ host: string }> }) {
  const { host } = await params;
  const hostname = host.toLowerCase();
  const r = await loadStoreByHost(hostname);
  const hostMode = (await headers()).get("x-sf-mode") === "host";
  return sitemapResponse(r?.kind === "serve" ? r.store : null, request, hostMode ? "" : `/d/${hostname}`);
}
