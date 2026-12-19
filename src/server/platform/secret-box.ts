/**
 * Encryption at rest for platform staff TOTP secrets: AES-256-GCM with a 32-byte key from PLATFORM_TOTP_KEY
 * (standard base64). The admin id is bound in as additional authenticated data, so a ciphertext copied onto another
 * admin's row does not decrypt. Format: `v1.<iv>.<tag>.<ciphertext>` (base64url parts).
 *
 * Production: the key is required whenever the portal is on (config.ts refuses to start without it, and this module
 * throws). Development and tests: a fixed, publicly known key is used with a loud warning; never use it for real staff.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { logger } from "@/server/logging";

const VERSION = "v1";

/** Strict: standard base64 that decodes to exactly 32 bytes. Returns null otherwise. Never echoes the value. */
export function parseTotpKey(raw: string | undefined): Buffer | null {
  const v = (raw ?? "").trim();
  if (!v || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return null;
  const buf = Buffer.from(v, "base64");
  if (buf.length !== 32 || buf.toString("base64") !== v) return null;
  return buf;
}

/** Publicly known development key: anyone can read it here, so it protects nothing. */
const DEV_KEY = createHash("sha256").update("digitechzo-commerce-DEVELOPMENT-ONLY-platform-totp-key").digest();
let warned = false;

export function getTotpKey(env: Record<string, string | undefined> = process.env): Buffer {
  const parsed = parseTotpKey(env.PLATFORM_TOTP_KEY);
  if (parsed) return parsed;
  if ((env.PLATFORM_TOTP_KEY ?? "").trim()) throw new Error("PLATFORM_TOTP_KEY must be 32 bytes in standard base64 (value hidden).");
  if (env.NODE_ENV === "production") throw new Error("PLATFORM_TOTP_KEY is required in production for staff two-step sign-in.");
  if (!warned) {
    warned = true;
    logger.warn(
      "PLATFORM_TOTP_KEY is not set: using the PUBLIC development key to encrypt staff two-step secrets. Never use this for real staff accounts.",
    );
  }
  return DEV_KEY;
}

export function encryptSecret(plain: string, aad: string, key: Buffer = getTotpKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

/** Throws on a wrong key, wrong admin id (AAD), unknown version or any tampering. */
export function decryptSecret(box: string, aad: string, key: Buffer = getTotpKey()): string {
  const parts = box.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) throw new Error("Unreadable encrypted secret.");
  const iv = Buffer.from(parts[1]!, "base64url");
  const tag = Buffer.from(parts[2]!, "base64url");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Unreadable encrypted secret.");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(parts[3]!, "base64url")), decipher.final()]).toString("utf8");
}
