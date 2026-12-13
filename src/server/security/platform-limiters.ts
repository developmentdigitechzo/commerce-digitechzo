import { RateLimiter } from "./rate-limit";

/**
 * Platform sign-in limiters. Stricter than the merchant ones: there are only a handful of staff, so a human never
 * gets near these numbers. Named so `RATE_LIMIT_STORE=database` shares them across processes (like `authLimiters`).
 * The per-email bucket is keyed by the email alone (not IP + email) so a spread-out guessing run is still bounded;
 * the cost is that someone hammering a staff email can briefly block that person (documented in ADR-PLT-1).
 */
export const platformLoginLimiters = {
  /** 8 attempts burst per IP, one more every 30 seconds. */
  perIp: new RateLimiter(8, 1 / 30, 10_000, "platform_login_ip"),
  /** 6 attempts burst per email (any IP), one more every 60 seconds. */
  perEmail: new RateLimiter(6, 1 / 60, 10_000, "platform_login_email"),
  /** 40 attempts burst across everyone, one more every 5 seconds. A few staff never reach this. */
  global: new RateLimiter(40, 1 / 5, 10, "platform_login_global"),
};
export type PlatformLoginLimiters = {
  perIp: RateLimiter;
  perEmail: RateLimiter;
  /** Backstop across ALL sign-in attempts so a spoofed client IP cannot buy unlimited scrypt work. */
  global?: RateLimiter;
};
