import { RateLimiter } from "./rate-limit";

/** Limiters for the account lifecycle (shared across processes when RATE_LIMIT_STORE=database). */
export const accountLimiters = {
  /** Password-reset requests: bounds mail volume per address and per client. */
  resetPerEmail: new RateLimiter(3, 1 / 300, 10_000, "acct_reset_email"),
  resetPerIp: new RateLimiter(8, 1 / 20, 10_000, "acct_reset_ip"),
  /** Applying a reset or invitation token: slows guessing (tokens are 256-bit, this is defence in depth). */
  tokenPerIp: new RateLimiter(20, 1 / 6, 10_000, "acct_token_ip"),
  /** Asking for another verification email. */
  verifyResend: new RateLimiter(3, 1 / 120, 10_000, "acct_verify_resend"),
  /** Team invitations and resends per workspace: 20 burst, one more every 3 minutes. */
  invitePerTenant: new RateLimiter(20, 1 / 180, 10_000, "acct_invite_tenant"),
  /** "Test connection" buttons (WooCommerce, AI key): each press calls an outside service. 6 burst, one more every 20 s. */
  connectionTest: new RateLimiter(6, 1 / 20, 10_000, "acct_connection_test"),
};
