import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadPublicStore, type SearchParams } from "@/components/storefront/load";
import { AccountRoute, accountMetadata } from "@/components/storefront/account/route";
import type { StorefrontTarget } from "@/components/storefront/render";

type Props = { params: Promise<{ slug: string; path?: string[] }>; searchParams: Promise<SearchParams> };

/**
 * Shopper account area of one store. The store comes from the slug, the shopper from that store's own cookie:
 * nothing about identity is read from the request body. Host mode is marked by src/proxy.ts (`x-sf-mode`).
 */
async function resolve(slug: string): Promise<StorefrontTarget> {
  const store = await loadPublicStore(slug.toLowerCase());
  if (!store) notFound();
  const hostMode = (await headers()).get("x-sf-mode") === "host";
  return { store, basePath: hostMode ? "" : `/s/${store.slug}`, preview: false };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return accountMetadata(await resolve(slug));
}

export default async function BuyerAccountPage({ params, searchParams }: Props) {
  const { slug, path = [] } = await params;
  return <AccountRoute target={await resolve(slug)} segments={path} sp={await searchParams} />;
}
