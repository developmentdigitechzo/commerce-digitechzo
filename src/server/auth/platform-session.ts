import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isPlatformEnabled, platformCookieName, platformPendingCookieName } from "@/lib/platform-flag";
import { getDb } from "@/server/db/client";
import { PLATFORM_SESSION_TTL_MS, resolvePlatformSession } from "@/server/modules/platform-auth";
import type { PlatformContext } from "@/server/platform/permissions";

/** Separate cookie from the merchant `dtz_session`: neither identity can be read through the other. */
export async function setPlatformSessionCookie(token: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(platformCookieName(), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/", // required by the __Host- prefix
    expires: expiresAt,
    maxAge: Math.floor(PLATFORM_SESSION_TTL_MS / 1000),
  });
}

export async function clearPlatformSessionCookie() {
  (await cookies()).delete(platformCookieName());
}

/** Pending second-step cookie: holds the raw challenge token (only its hash is stored), expires with the challenge. */
export async function setPlatformPendingCookie(token: string, expiresAt: Date) {
  (await cookies()).set(platformPendingCookieName(), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    expires: expiresAt,
    maxAge: Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  });
}

export async function readPlatformPendingToken(): Promise<string | null> {
  return (await cookies()).get(platformPendingCookieName())?.value ?? null;
}

/** Overwrites with the same attributes (a `__Host-` cookie is only replaced by a Secure, path=/ cookie). */
export async function clearPlatformPendingCookie() {
  (await cookies()).set(platformPendingCookieName(), "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}

export async function readPlatformToken(): Promise<string | null> {
  return (await cookies()).get(platformCookieName())?.value ?? null;
}

/** Fails closed: with the portal switched off there is no platform identity at all. */
export const getPlatformAdmin = cache(async (): Promise<PlatformContext | null> => {
  if (!isPlatformEnabled()) return null;
  const token = await readPlatformToken();
  if (!token) return null;
  return resolvePlatformSession(await getDb(), token);
});

/** Use first in every platform page and action: 404 when disabled, login redirect when not signed in. */
export async function requirePlatformAdmin(): Promise<PlatformContext> {
  if (!isPlatformEnabled()) notFound();
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/platform/login");
  return admin;
}
