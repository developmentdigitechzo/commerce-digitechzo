import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * WooCommerce signs each webhook delivery with `X-WC-Webhook-Signature: base64(HMAC-SHA256(secret, raw body))`.
 * The comparison is constant time over the fixed 32-byte digests. The RAW request bytes must be used:
 * re-serialized JSON would not match.
 */
export function wooSignature(rawBody: Buffer, secret: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("base64");
}

export function verifyWooSignature(rawBody: Buffer, header: string | null | undefined, secret: string): boolean {
  if (!header || !secret || header.length > 128) return false;
  const given = header.trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(given)) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const actual = Buffer.from(given, "base64");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
