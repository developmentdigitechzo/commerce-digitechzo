import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isPlatformEnabled, platformCookieName } from "@/lib/platform-flag";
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
