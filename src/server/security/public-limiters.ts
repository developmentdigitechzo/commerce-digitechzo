import { RateLimiter } from "./rate-limit";

/**
 * Per-IP limiters for the PUBLIC storefront endpoints (cart quote, checkout, order lookup).
 * In-process like the auth limiters; moves to the database with BL-PLT-07 if the app ever runs on
 * several processes. Numbers: a human browsing a cart never gets near them, a script does.
 */
export const checkoutLimiters = {
  /** Cart quotes: 60 burst, then 1 per second. */
  quote: new RateLimiter(60, 1),
  /** Placing orders: 8 burst, then one per 15 seconds. */
  place: new RateLimiter(8, 1 / 15),
  /** Order lookups guess order number + email/phone, so they are the strictest: 10 burst, one per 12 s. */
  lookup: new RateLimiter(10, 1 / 12),
  /** Test-payment simulation (development only). */
  simulate: new RateLimiter(10, 1 / 6),
};
