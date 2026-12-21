import type { MetadataRoute } from "next";
import { siteBaseUrl } from "@/components/marketing/metadata";
import { MARKETING_PAGES } from "@/content/marketing";

// Reads APP_URL at request time. Served only on the platform host: on a store host `/sitemap.xml` is
// rewritten by src/proxy.ts to that store's own sitemap (src/app/s/[slug]/sitemap.xml).
export const dynamic = "force-dynamic";

/** Public pages that live outside the marketing content modules. */
const OTHER_PUBLIC_PATHS = ["/", "/pricing"];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteBaseUrl();
  const paths = [...OTHER_PUBLIC_PATHS, ...MARKETING_PAGES.filter((p) => !p.meta.noindex).map((p) => p.meta.path)];
  return paths.map((path) => ({ url: `${base}${path === "/" ? "/" : path}` }));
}
