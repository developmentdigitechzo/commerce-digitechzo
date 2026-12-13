/**
 * Small in-process token bucket. Good enough for the single-process modular monolith;
 * if the app is ever scaled to several processes this must move to the database
 * (tracked as BL-PLT-07). Memory is bounded by evicting idle buckets.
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
  ) {}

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
  perIp: new RateLimiter(10, 1 / 6),
  /** 5 attempts burst per email, one more every 30 seconds. */
  perEmail: new RateLimiter(5, 1 / 30),
};
