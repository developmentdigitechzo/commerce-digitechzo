import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { normalizeRequestHost } from "@/lib/hostname";
import { loadStoreByHost, type SearchParams } from "@/components/storefront/load";
import { StorefrontRoute, storefrontMetadata, type StorefrontTarget } from "@/components/storefront/render";

type Props = { params: Promise<{ host: string; path?: string[] }>; searchParams: Promise<SearchParams> };

/**
 * Public storefront on a merchant's own domain. The hostname is the only identity input; the store is resolved
 * server-side and only when the domain's DNS is VERIFIED. Other variants (www / non-www, non-primary domains)
 * answer 308 to the store's canonical host. src/proxy.ts rewrites custom hosts here and marks `x-sf-mode: host`.
 */
async function resolve(host: string, path: string[], sp: SearchParams): Promise<StorefrontTarget> {
  let hostname: string;
  try {
    hostname = normalizeRequestHost(decodeURIComponent(host));
  } catch {
    notFound();
  }
  const r = await loadStoreByHost(hostname);
  if (!r) notFound();
  if (r.kind === "redirect") {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) qs.append(k, one);
    const q = qs.toString();
    permanentRedirect(`${r.origin}${path.length ? `/${path.map(encodeURIComponent).join("/")}` : ""}${q ? `?${q}` : ""}`);
  }
  const hostMode = (await headers()).get("x-sf-mode") === "host";
  return { store: r.store, basePath: hostMode ? "" : `/d/${hostname}`, preview: false };
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { host, path = [] } = await params;
  const sp = await searchParams;
  return storefrontMetadata(await resolve(host, path, sp), path, sp);
}

export default async function CustomDomainStorefrontPage({ params, searchParams }: Props) {
  const { host, path = [] } = await params;
  const sp = await searchParams;
  return <StorefrontRoute target={await resolve(host, path, sp)} segments={path} sp={sp} />;
}
