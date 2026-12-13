import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadPublicStore, type SearchParams } from "@/components/storefront/load";
import { StorefrontRoute, storefrontMetadata, type StorefrontTarget } from "@/components/storefront/render";

type Props = { params: Promise<{ slug: string; path?: string[] }>; searchParams: Promise<SearchParams> };

/**
 * Public storefront. The slug is the only identity input; the store is resolved server-side from it.
 * Host mode (`<slug>.<root>`) is rewritten here by src/proxy.ts and marked with the internal `x-sf-mode` header.
 */
async function resolve(slug: string): Promise<StorefrontTarget> {
  const store = await loadPublicStore(slug.toLowerCase());
  if (!store) notFound();
  const hostMode = (await headers()).get("x-sf-mode") === "host";
  return { store, basePath: hostMode ? "" : `/s/${store.slug}`, preview: false };
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug, path = [] } = await params;
  return storefrontMetadata(await resolve(slug), path, await searchParams);
}

export default async function PublicStorefrontPage({ params, searchParams }: Props) {
  const { slug, path = [] } = await params;
  return <StorefrontRoute target={await resolve(slug)} segments={path} sp={await searchParams} />;
}
