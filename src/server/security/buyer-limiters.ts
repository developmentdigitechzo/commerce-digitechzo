import { RateLimiter } from "./rate-limit";

/**
 * Limiters for buyer (shopper) accounts on the public storefront. Named, so RATE_LIMIT_STORE=database shares
 * them across processes (takeAsync). Per-email keys always include the store id: the same email at two stores
 * is two unrelated accounts.
 */
export const buyerLimiters = {
  /** Sign-in: 10 burst per IP, one more every 6 s; 5 burst per IP+store+email, one more every 30 s. */
  loginPerIp: new RateLimiter(10, 1 / 6, 10_000, "buyer_login_ip"),
  loginPerEmail: new RateLimiter(5, 1 / 30, 10_000, "buyer_login_email"),
  /** Per account across all addresses: generous, so a stranger cannot lock a buyer out, but a distributed guess is slowed. */
  loginPerAccount: new RateLimiter(30, 1 / 20, 10_000, "buyer_login_account"),
  /** Sign-up: each attempt costs a password hash and may queue an email. */
  signupPerIp: new RateLimiter(6, 1 / 30, 10_000, "buyer_signup_ip"),
  signupPerEmail: new RateLimiter(3, 1 / 300, 10_000, "buyer_signup_email"),
  resetPerIp: new RateLimiter(8, 1 / 20, 10_000, "buyer_reset_ip"),
  resetPerEmail: new RateLimiter(3, 1 / 300, 10_000, "buyer_reset_email"),
  /** Applying a reset or verification token. */
  tokenPerIp: new RateLimiter(20, 1 / 6, 10_000, "buyer_token_ip"),
  /** Account changes (profile, addresses, wishlist, reviews, cancel requests) per account. */
  writePerAccount: new RateLimiter(40, 1 / 2, 10_000, "buyer_write_account"),
  /** Public reads keyed by IP (wishlist state, recently viewed cards, reviews). */
  readPerIp: new RateLimiter(120, 2, 10_000, "buyer_read_ip"),
};
