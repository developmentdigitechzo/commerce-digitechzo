import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { getDb } from "@/server/db/client";
import type { Store } from "@/server/db/schema";
import { BUYER_SESSION_TTL_MS, resolveBuyerSession, type BuyerContext } from "@/server/modules/buyer-auth";
import { canonicalOriginForStore } from "@/server/modules/domains";
import { appBaseUrl } from "@/server/email/links";

/**
 * Buyer (shopper) session cookie. NEVER the merchant cookie (`dtz_session`): different name, different table,
 * different resolver, so neither kind of session can ever be read as the other.
 *
 * Scope rules:
 * - Name carries the store id, so two stores never read each other's cookie even on a shared host.
 * - Path mode (`/s/<slug>` on the platform host): Path=/s/<slug>, so the cookie is sent to that store's pages only.
 * - Host mode (`<slug>.<root>` or a verified custom domain; src/proxy.ts marks these `x-sf-mode: host`): Path=/ and
 *   NO Domain attribute, so the browser keeps it host-only (never shared with sibling subdomains).
 * - httpOnly, SameSite=Lax, Secure in production.
 * The database row is bound to (tenant, store) as well: a cookie replayed at another store resolves to nothing.
 */
type StoreRef = Pick<Store, "id" | "tenantId" | "slug">;

export const buyerCookieName = (store: Pick<Store, "id">) => `dtz_buyer_${store.id.replace(/-/g, "").slice(0, 16)}`;

/** "" in host mode, `/s/<slug>` in path mode. The header is set only by our proxy (client copies are stripped). */
export async function storeBasePath(store: Pick<Store, "slug">): Promise<string> {
  return (await headers()).get("x-sf-mode") === "host" ? "" : `/s/${store.slug ?? ""}`;
}

export async function setBuyerCookie(store: StoreRef, token: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(buyerCookieName(store), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: (await storeBasePath(store)) || "/",
    expires: expiresAt,
    maxAge: Math.floor(BUYER_SESSION_TTL_MS / 1000),
  });
}

export async function clearBuyerCookie(store: StoreRef) {
  const jar = await cookies();
  jar.set(buyerCookieName(store), "", { httpOnly: true, sameSite: "lax", path: (await storeBasePath(store)) || "/", maxAge: 0 });
}

export async function readBuyerToken(store: Pick<Store, "id">): Promise<string | null> {
  return (await cookies()).get(buyerCookieName(store))?.value ?? null;
}

const lookup = cache(async (storeId: string, tenantId: string, token: string): Promise<BuyerContext | null> => resolveBuyerSession(await getDb(), { id: storeId, tenantId }, token));

/** The signed-in buyer of THIS store, or null. Store comes from the route, identity from the cookie; nothing from the request body. */
export async function getBuyer(store: Pick<Store, "id" | "tenantId">): Promise<BuyerContext | null> {
  const token = await readBuyerToken(store);
  return token ? lookup(store.id, store.tenantId, token) : null;
}

/** Base of links placed in buyer emails: the store's canonical public address (trusted configuration, never the Host header). */
export async function buyerLinkBase(store: Store): Promise<string> {
  return (await canonicalOriginForStore(await getDb(), store)) ?? `${appBaseUrl()}/s/${store.slug ?? ""}`;
}
