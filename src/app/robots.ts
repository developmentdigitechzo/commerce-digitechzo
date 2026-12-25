import type { MetadataRoute } from "next";
import { siteBaseUrl } from "@/components/marketing/metadata";

// Platform host only: on a store host `/robots.txt` is rewritten to that store's own file.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/app/", "/api/", "/platform/", "/login", "/signup", "/legal/"] }],
    sitemap: `${siteBaseUrl()}/sitemap.xml`,
  };
}
