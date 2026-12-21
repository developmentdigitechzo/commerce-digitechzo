/**
 * Buyer access to an order through the unguessable link token. Wrong, malformed, retired, other-store and
 * other-tenant tokens are all the same not_found (no enumeration). The token is hashed before it touches
 * the database and the stored hash is compared in constant time. Callers must rate-limit. Never log the token.
 */
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { orders, stores, type Order } from "@/server/db/schema";
import { safeEqual, sha256 } from "@/server/security/crypto";
import { DomainError } from "./errors";

export const ACCESS_TOKEN_SHAPE = /^[A-Za-z0-9_-]{32}$/;
export const hashAccessToken = (token: string) => sha256(`order-access:${token}`);
export const lookupNotFound = () => new DomainError("not_found", "We could not find an order with those details.");

export async function nativeStoreRow(db: Db, storeId: string) {
  if (!z.uuid().safeParse(storeId).success) return null;
  const [store] = await db
    .select({ id: stores.id, tenantId: stores.tenantId, mode: stores.mode, name: stores.name, slug: stores.slug, timezone: stores.timezone, country: stores.country })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1);
  return store && store.mode === "native" ? store : null;
}

export async function findOrderByAccessToken(db: Db, storeId: string, token: string): Promise<Order> {
  if (typeof token !== "string" || !ACCESS_TOKEN_SHAPE.test(token)) throw lookupNotFound();
  const store = await nativeStoreRow(db, storeId);
  if (!store) throw lookupNotFound();
  const hash = hashAccessToken(token);
  const [o] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, store.tenantId), eq(orders.storeId, store.id), eq(orders.accessTokenHash, hash)))
    .limit(1);
  if (!o || !o.accessTokenHash || !safeEqual(o.accessTokenHash, hash)) throw lookupNotFound();
  return o;
}
