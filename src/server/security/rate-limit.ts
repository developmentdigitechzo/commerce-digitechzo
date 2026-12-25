/**
 * Token bucket limiter with two backends behind one class:
 *
 * - `take(key)`: in-process, synchronous (default; used by unit tests and single-process dev).
 * - `takeAsync(key)`: uses the Postgres-backed shared bucket (`rate-limit-db.ts`) when the limiter has a
 *   `name` and RATE_LIMIT_STORE=database, so limits hold across several processes (BL-PLT-07).
 *   If the database call fails it falls back to the in-process bucket (degraded, logged), never to "allow all".
 *
 * Memory of the in-process backend is bounded by evicting idle buckets.
 */
interface Bucket {
  tokens: number;
  updatedAt: number;
}

export class RateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    private readonly maxKeys = 10_000,
    /** Required for the shared backend; identifies this limiter's rows. */
    private readonly name?: string,
  ) {}

  /** Async take: shared Postgres bucket when RATE_LIMIT_STORE=database, otherwise the in-process bucket. */
  async takeAsync(key: string): Promise<boolean> {
    if (this.name && process.env.RATE_LIMIT_STORE?.trim().toLowerCase() === "database") {
      try {
        const [{ takeFromDb }, { getDb }] = await Promise.all([import("./rate-limit-db"), import("@/server/db/client")]);
        return await takeFromDb(await getDb(), { name: this.name, capacity: this.capacity, refillPerSecond: this.refillPerSecond }, key);
      } catch (e) {
        const { logger } = await import("@/server/logging");
        logger.warn("shared rate limiter unavailable; using in-process bucket", { limiter: this.name, error: e });
      }
    }
    return this.take(key);
  }

  /** Returns true when the request is allowed. */
  take(key: string, now = Date.now()): boolean {
    let b = this.buckets.get(key);
    if (!b) {
      if (this.buckets.size >= this.maxKeys) this.evict(now);
      b = { tokens: this.capacity, updatedAt: now };
      this.buckets.set(key, b);
    }
    const elapsed = Math.max(0, now - b.updatedAt) / 1000;
    b.tokens = Math.min(this.capacity, b.tokens + elapsed * this.refillPerSecond);
    b.updatedAt = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  private evict(now: number) {
    const idleMs = (this.capacity / this.refillPerSecond) * 1000;
    for (const [k, b] of this.buckets) {
      if (now - b.updatedAt > idleMs) this.buckets.delete(k);
    }
    if (this.buckets.size >= this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest !== undefined) this.buckets.delete(oldest);
    }
  }
}

/**
 * Client IP for rate limiting. Uses the RIGHTMOST X-Forwarded-For entry (the hop appended by
 * our own reverse proxy) — the leftmost entries are client-controlled and trivially spoofed.
 * Falls back to X-Real-IP, then a shared bucket. Revisit when the production proxy is known.
 */
export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  const last = xff?.split(",").map((s) => s.trim()).filter(Boolean).pop();
  return last || headers.get("x-real-ip")?.trim() || "unknown";
}

/** Shared limiters for credential endpoints (brute force + scrypt CPU/memory exhaustion). */
export const authLimiters = {
  /** 10 attempts burst per IP, one more every 6 seconds. */
  perIp: new RateLimiter(10, 1 / 6, 10_000, "auth_ip"),
  /** 5 attempts burst per email, one more every 30 seconds. */
  perEmail: new RateLimiter(5, 1 / 30, 10_000, "auth_email"),
  /** Per account across all addresses: a generous burst so a real owner is never locked out, but a distributed guess is slowed. */
  perAccount: new RateLimiter(30, 1 / 20, 10_000, "auth_account"),
};
