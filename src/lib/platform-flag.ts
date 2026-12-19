/**
 * Pure helpers for the platform super-admin portal switch (no I/O, no server-only: the proxy uses them too).
 * The portal is OFF unless PLATFORM_ADMIN_ENABLED is exactly "true" (case-insensitive, trimmed). Anything else,
 * including unset, is off: the portal fails closed.
 */
export function isPlatformEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (env.PLATFORM_ADMIN_ENABLED ?? "").trim().toLowerCase() === "true";
}

/** Portal pages (/platform...) and any portal API (/api/platform...). `/platformer` is not a portal path. */
export function isPlatformPath(pathname: string): boolean {
  // Match on the decoded, slash-collapsed path so `//platform` and `/%70latform` cannot slip past the gate.
  let p = pathname;
  for (let i = 0; i < 3; i++) {
    try {
      const d = decodeURIComponent(p);
      if (d === p) break;
      p = d;
    } catch {
      break;
    }
  }
  p = p.replace(/\/{2,}/g, "/");
  return /^\/(?:api\/)?platform(?:\/|$)/i.test(p);
}

/** Separate from the merchant cookie (`dtz_session`). `__Host-` pins it to this exact host, Secure, path `/`. */
export function platformCookieName(nodeEnv: string | undefined = process.env.NODE_ENV): string {
  return nodeEnv === "production" ? "__Host-dtz_platform" : "dtz_platform";
}

/** Short-lived "password accepted, second step pending" cookie (BL-PLT-23). Never opens the portal by itself. */
export function platformPendingCookieName(nodeEnv: string | undefined = process.env.NODE_ENV): string {
  return nodeEnv === "production" ? "__Host-dtz_platform_pending" : "dtz_platform_pending";
}
