import { createHash, timingSafeEqual } from "node:crypto";

/** Minimum secret length accepted (shorter values are treated as "not configured"). */
export const MIN_WORKER_SECRET_LENGTH = 16;

/**
 * Constant-time comparison. Both sides are hashed first so the comparison always runs over equal-length
 * buffers: neither the content nor the LENGTH of the secret leaks through timing.
 */
export function secretsMatch(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export type WorkerAuthResult = "ok" | "not_configured" | "unauthorized";

/** Checks `Authorization: Bearer <WORKER_SECRET>`. A missing/short WORKER_SECRET refuses everything. */
export function checkWorkerAuth(authorization: string | null, secret: string | undefined): WorkerAuthResult {
  if (!secret || secret.length < MIN_WORKER_SECRET_LENGTH) return "not_configured";
  const m = /^Bearer[ \t]+(\S+)$/i.exec(authorization ?? "");
  // Still compare against the expected secret on a malformed header so timing is uniform.
  const provided = m?.[1] ?? "";
  const ok = secretsMatch(provided, secret);
  return ok && m ? "ok" : "unauthorized";
}
