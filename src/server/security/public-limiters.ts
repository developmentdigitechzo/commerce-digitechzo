import { RateLimiter } from "./rate-limit";

/**
 * Per-IP limiters for the PUBLIC storefront endpoints (cart quote, checkout, order lookup).
 * Shared across processes when RATE_LIMIT_STORE=database (named limiters + takeAsync); in-process otherwise. Numbers: a human browsing a cart never gets near them, a script does.
 */
export const checkoutLimiters = {
  /** Cart quotes: 60 burst, then 1 per second. */
  quote: new RateLimiter(60, 1, 10_000, "checkout_quote"),
  /** Placing orders: 8 burst, then one per 15 seconds. */
  place: new RateLimiter(8, 1 / 15, 10_000, "checkout_place"),
  /** FALLBACK order lookup (number + email/phone) is guessable, so it is the strictest: 10 burst, one per 12 s. */
  lookup: new RateLimiter(10, 1 / 12, 10_000, "checkout_lookup"),
  /** Order link (token) reads: a refresh or status poll is fine, token guessing is hopeless anyway: 30 burst, one per 4 s. */
  token: new RateLimiter(30, 1 / 4, 10_000, "checkout_order_token"),
  /** Test-payment simulation (development only). */
  simulate: new RateLimiter(10, 1 / 6, 10_000, "checkout_simulate"),
};
