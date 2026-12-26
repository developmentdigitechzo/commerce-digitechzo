import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encryption for external platform credentials (BL-INT-05): AES-256-GCM with a 96-bit random IV and a
 * 128-bit tag. The key comes from INTEGRATION_CREDENTIALS_KEY (32 bytes, base64 or base64url).
 *
 * Every ciphertext is bound to its owner through additional authenticated data (AAD), normally
 * `<tenant id>:<store id>:<credential kind>`. Copying a ciphertext into another tenant's row, or
 * decrypting it for another purpose, fails authentication instead of revealing the secret.
 *
 * Stored format: `v1.<key id>.<iv b64url>.<tag b64url>.<ciphertext b64url>`.
 *
 * Production: a missing or invalid key fails closed (encrypt/decrypt throw); nothing ever falls back to
 * plaintext. Development and tests use a FIXED, PUBLICLY KNOWN key and log one warning; never use those
 * environments for real merchant credentials.
 */

const VERSION = "v1";
const KEY_ID = "k1";
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Plaintext limit: platform keys and secrets are short; anything larger is a bug or an attack. */
export const MAX_SECRET_CHARS = 512;

export class SecretBoxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretBoxError";
  }
}

/** Development/test-only key. Public by design: it protects nothing. */
const DEV_KEY = Buffer.alloc(32, 0x5a);
let warned = false;

export function parseCredentialsKey(raw: string | undefined): Buffer | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  const normalized = v.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) return null;
  const buf = Buffer.from(normalized, "base64");
  return buf.length === 32 ? buf : null;
}

/** Resolves the key for this process. Throws in production when it is missing or malformed. */
export function credentialsKey(env: Record<string, string | undefined> = process.env): Buffer {
  const parsed = parseCredentialsKey(env.INTEGRATION_CREDENTIALS_KEY);
  if (parsed) return parsed;
  if (env.INTEGRATION_CREDENTIALS_KEY?.trim()) {
    throw new SecretBoxError("INTEGRATION_CREDENTIALS_KEY must be 32 bytes encoded as base64 (value hidden).");
  }
  if (env.NODE_ENV === "production") {
    throw new SecretBoxError(
      "INTEGRATION_CREDENTIALS_KEY is required in production before any store connector can save credentials.",
    );
  }
  if (!warned && env.NODE_ENV !== "test") {
    warned = true;
    console.warn(
      "[secret-box] INTEGRATION_CREDENTIALS_KEY is not set: using the fixed development key. Never store real credentials here.",
    );
  }
  return DEV_KEY;
}

/** True when this server can store connector credentials (pages say so before asking for keys). */
export function canStoreCredentials(): boolean {
  try {
    return credentialsKey().length === 32;
  } catch {
    return false;
  }
}

export function encryptSecret(plaintext: string, aad: string, key: Buffer = credentialsKey()): string {
  if (typeof plaintext !== "string" || plaintext.length === 0 || plaintext.length > MAX_SECRET_CHARS) {
    throw new SecretBoxError("Secret is empty or too long.");
  }
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, KEY_ID, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptSecret(stored: string, aad: string, key: Buffer = credentialsKey()): string {
  const parts = stored.split(".");
  if (parts.length !== 5 || parts[0] !== VERSION || parts[1] !== KEY_ID) {
    throw new SecretBoxError("Unsupported credential format.");
  }
  const iv = Buffer.from(parts[2]!, "base64url");
  const tag = Buffer.from(parts[3]!, "base64url");
  const ct = Buffer.from(parts[4]!, "base64url");
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new SecretBoxError("Unsupported credential format.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    // Never include ciphertext, key or plaintext fragments in the error.
    throw new SecretBoxError("Credential could not be decrypted (wrong key or tampered data).");
  }
}

/** Last four characters for display ("…a1b2"). Shorter secrets show nothing. */
export function lastFour(secret: string): string {
  return secret.length >= 12 ? secret.slice(-4) : "";
}
