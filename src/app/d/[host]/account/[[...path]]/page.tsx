import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { normalizeRequestHost } from "@/lib/hostname";
import { loadStoreByHost, type SearchParams } from "@/components/storefront/load";
import { AccountRoute, accountMetadata } from "@/components/storefront/account/route";
import type { StorefrontTarget } from "@/components/storefront/render";

type Props = { params: Promise<{ host: string; path?: string[] }>; searchParams: Promise<SearchParams> };

/**
 * Shopper account area on a merchant's own domain. Same rules as the sibling storefront route: the store is
 * resolved from the verified hostname only; non-canonical hosts answer 308 (without the query, which can carry nothing needed).
 */
async function resolve(host: string, path: string[]): Promise<StorefrontTarget> {
  let hostname: string;
  try {
    hostname = normalizeRequestHost(decodeURIComponent(host));
  } catch {
    notFound();
  }
  const r = await loadStoreByHost(hostname);
  if (!r) notFound();
  if (r.kind === "redirect") permanentRedirect(`${r.origin}/account${path.length ? `/${path.map(encodeURIComponent).join("/")}` : ""}`);
  const hostMode = (await headers()).get("x-sf-mode") === "host";
  return { store: r.store, basePath: hostMode ? "" : `/d/${hostname}`, preview: false };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host, path = [] } = await params;
  return accountMetadata(await resolve(host, path));
}

export default async function CustomDomainBuyerAccountPage({ params, searchParams }: Props) {
  const { host, path = [] } = await params;
  return <AccountRoute target={await resolve(host, path)} segments={path} sp={await searchParams} />;
}
