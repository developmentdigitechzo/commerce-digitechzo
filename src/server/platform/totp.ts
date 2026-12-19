/**
 * RFC 6238 time-based one-time codes (TOTP) and RFC 4648 base32, using node:crypto only (no dependency).
 * SHA-1, 6 digits, 30-second steps, accepts one step either side for clock drift. Pure functions: no I/O,
 * no logging, so a secret or a code can never end up in a log from here.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Steps accepted either side of "now" (30 s of clock drift each way). */
export const TOTP_WINDOW = 1;
export const TOTP_SECRET_BYTES = 20;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(data: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Case-insensitive; ignores spaces, dashes and trailing `=` padding. Throws on any other character. */
export function base32Decode(input: string): Buffer {
  const clean = input.replace(/[\s-]/g, "").replace(/=+$/, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error("Invalid base32 character.");
    value = ((value << 5) | idx) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 20 random bytes (160 bits, the RFC 4226 recommendation), base32 without padding (32 characters). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(TOTP_SECRET_BYTES));
}

/** RFC 4226 HOTP with dynamic truncation. */
export function hotp(key: Buffer, counter: number, digits = TOTP_DIGITS): string {
  if (!Number.isSafeInteger(counter) || counter < 0) throw new Error("Invalid counter.");
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", key).update(msg).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const bin = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export function totpStep(nowMs: number, period = TOTP_PERIOD_SECONDS): number {
  return Math.floor(nowMs / 1000 / period);
}

/** Code for a base32 secret at a time (ms). `digits` is only changed by the RFC test vectors. */
export function totpCode(secretBase32: string, nowMs: number, digits = TOTP_DIGITS): string {
  return hotp(base32Decode(secretBase32), totpStep(nowMs), digits);
}

/** Code for an explicit step number (used by tests and by the e2e journey). */
export function totpCodeAtStep(secretBase32: string, step: number, digits = TOTP_DIGITS): string {
  return hotp(base32Decode(secretBase32), step, digits);
}

/** Strips spaces; returns the 6 digits or null when the input is not a 6-digit code. */
export function normalizeTotpCode(input: string): string | null {
  const c = input.replace(/\s/g, "");
  return /^\d{6}$/.test(c) ? c : null;
}

/**
 * Returns the matched step (so the caller can refuse a replay of that step) or null. Every candidate in the window
 * is computed and compared in constant time, so the response time does not reveal which step matched.
 */
export function verifyTotp(secretBase32: string, code: string, nowMs: number, window = TOTP_WINDOW): number | null {
  const normalized = normalizeTotpCode(code);
  if (!normalized) return null;
  const key = base32Decode(secretBase32);
  const now = totpStep(nowMs);
  const given = Buffer.from(normalized);
  let matched: number | null = null;
  for (let s = now - window; s <= now + window; s++) {
    if (s < 0) continue;
    if (timingSafeEqual(Buffer.from(hotp(key, s)), given) && matched === null) matched = s;
  }
  return matched;
}

/** Standard `otpauth://` link understood by authenticator apps (tap it on a phone to add the account). */
export function otpauthUri(input: { secret: string; account: string; issuer: string }): string {
  const label = encodeURIComponent(`${input.issuer}:${input.account}`);
  const q = new URLSearchParams({
    secret: input.secret,
    issuer: input.issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${q.toString()}`;
}
