/**
 * Small standalone secret store helper: AES-256-GCM with a server key from the environment.
 *
 * Format (text, versioned so the key or algorithm can be rotated later without guessing):
 *   v1.<keyId>.<iv b64url>.<ciphertext b64url>.<auth tag b64url>
 * `keyId` is the first 8 hex characters of sha256(key): it tells which key sealed a value (never the key).
 * Optional `aad` binds a value to its owner (we pass the tenant id), so a ciphertext copied into
 * another tenant's row does not decrypt.
 *
 * Env: INTEGRATION_CREDENTIALS_KEY = 32 random bytes, base64 (or base64url).
 *      INTEGRATION_CREDENTIALS_KEY_PREVIOUS (optional) = the previous key, accepted for decryption only.
 * Generate: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 *
 * Nothing here logs, and errors never include plaintext or key material.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const SECRET_KEY_ENV = "INTEGRATION_CREDENTIALS_KEY";
export const SECRET_KEY_PREVIOUS_ENV = "INTEGRATION_CREDENTIALS_KEY_PREVIOUS";
const VERSION = "v1";

export class SecretBoxError extends Error {
  constructor(
    public readonly code: "key_missing" | "key_invalid" | "malformed" | "unknown_key" | "tampered",
    message: string,
  ) {
    super(message);
    this.name = "SecretBoxError";
  }
}

function decodeKey(raw: string | undefined, name: string): Buffer | null {
  const v = raw?.trim();
  if (!v) return null;
  const buf = Buffer.from(v.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (buf.length !== 32) throw new SecretBoxError("key_invalid", `${name} must be 32 bytes, base64 encoded.`);
  return buf;
}

const keyId = (key: Buffer) => createHash("sha256").update(key).digest("hex").slice(0, 8);

export interface SecretKeys {
  current: Buffer;
  previous: Buffer | null;
}

/** Reads the keys from the environment. Throws `key_missing` when no key is configured. */
export function loadSecretKeys(env: Record<string, string | undefined> = process.env): SecretKeys {
  const current = decodeKey(env[SECRET_KEY_ENV], SECRET_KEY_ENV);
  if (!current) throw new SecretBoxError("key_missing", `${SECRET_KEY_ENV} is not set on the server.`);
  return { current, previous: decodeKey(env[SECRET_KEY_PREVIOUS_ENV], SECRET_KEY_PREVIOUS_ENV) };
}

export function isSecretBoxConfigured(env: Record<string, string | undefined> = process.env): boolean {
  try {
    loadSecretKeys(env);
    return true;
  } catch {
    return false;
  }
}

export function encryptSecret(plaintext: string, aad: string, keys: SecretKeys = loadSecretKeys()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys.current, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [VERSION, keyId(keys.current), iv.toString("base64url"), ct.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(".");
}

export function decryptSecret(sealed: string, aad: string, keys: SecretKeys = loadSecretKeys()): string {
  const parts = sealed.split(".");
  if (parts.length !== 5 || parts[0] !== VERSION) throw new SecretBoxError("malformed", "Stored secret has an unknown format.");
  const [, id, ivB64, ctB64, tagB64] = parts as [string, string, string, string, string];
  const key = [keys.current, keys.previous].find((k): k is Buffer => !!k && keyId(k) === id);
  if (!key) throw new SecretBoxError("unknown_key", "Stored secret was sealed with a key this server does not have.");
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  if (iv.length !== 12 || tag.length !== 16) throw new SecretBoxError("malformed", "Stored secret has an unknown format.");
  try {
    const d = createDecipheriv("aes-256-gcm", key, iv);
    d.setAAD(Buffer.from(aad, "utf8"));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(Buffer.from(ctB64, "base64url")), d.final()]).toString("utf8");
  } catch {
    throw new SecretBoxError("tampered", "Stored secret failed its integrity check.");
  }
}

/** True when the value was sealed with the previous key and should be re-encrypted with the current one. */
export function needsRotation(sealed: string, keys: SecretKeys = loadSecretKeys()): boolean {
  return sealed.split(".")[1] !== keyId(keys.current);
}

/** Re-seals a value under the current key (used by a rotation job; the plaintext never leaves this function). */
export function rotateSecret(sealed: string, aad: string, keys: SecretKeys = loadSecretKeys()): string {
  return encryptSecret(decryptSecret(sealed, aad, keys), aad, keys);
}
