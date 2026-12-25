import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireContext } from "@/server/auth/session";
import { authorize } from "@/server/tenancy/permissions";
import { getDb } from "@/server/db/client";
import { getStore } from "@/server/modules/stores";
import { isDomainError } from "@/server/modules/errors";
import { StorefrontRoute, storefrontMetadata, type StorefrontTarget } from "@/components/storefront/render";
import type { SearchParams } from "@/components/storefront/load";

type Props = { params: Promise<{ storeId: string; path?: string[] }>; searchParams: Promise<SearchParams> };

/** Authenticated preview: tenant check happens server-side in getStore (a foreign store id is a 404). Renders drafts. */
async function resolve(storeId: string): Promise<StorefrontTarget> {
  const { ctx } = await requireContext();
  try {
    authorize(ctx, "storefront.design"); // drafts are for people who may design; staff and analysts get a 404
  } catch {
    notFound();
  }
  const store = await getStore(await getDb(), ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  if (store.mode !== "native") notFound();
  return { store, basePath: `/app/stores/${store.id}/preview`, preview: true };
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { storeId, path = [] } = await params;
  return { ...(await storefrontMetadata(await resolve(storeId), path, await searchParams)), robots: { index: false, follow: false } };
}

export default async function PreviewPage({ params, searchParams }: Props) {
  const { storeId, path = [] } = await params;
  return <StorefrontRoute target={await resolve(storeId)} segments={path} sp={await searchParams} />;
}
