import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db/client";
import { resolveSession, type SessionInfo, SESSION_TTL_MS } from "@/server/modules/accounts";
import type { TenantContext } from "@/server/tenancy/permissions";

export const SESSION_COOKIE = "dtz_session";

export async function setSessionCookie(token: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export async function readSessionToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(SESSION_COOKIE)?.value ?? null;
}

/** Per-request memoized session lookup. */
export const getSession = cache(async (): Promise<SessionInfo | null> => {
  const token = await readSessionToken();
  if (!token) return null;
  return resolveSession(await getDb(), token);
});

export async function requireSession(): Promise<SessionInfo> {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

/** Use in every merchant page and server action: user + authorized tenant context. */
export async function requireContext(): Promise<{
  session: SessionInfo;
  ctx: TenantContext & { tenantName: string };
}> {
  const session = await requireSession();
  if (!session.context) redirect("/login?reason=no-workspace");
  return { session, ctx: session.context };
}
