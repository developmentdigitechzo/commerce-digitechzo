import { headers } from "next/headers";
import { loadPublicStore } from "@/components/storefront/load";
import { sitemapResponse } from "@/components/storefront/feeds";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = await loadPublicStore(slug.toLowerCase());
  const hostMode = (await headers()).get("x-sf-mode") === "host";
  return sitemapResponse(store, request, hostMode ? "" : `/s/${slug.toLowerCase()}`);
}
