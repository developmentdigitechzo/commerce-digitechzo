/**
 * Password reset and email verification.
 *
 * Tokens: 256 random bits, only sha256 stored, single use (claimed with one conditional UPDATE, so two
 * concurrent uses cannot both win), short expiry (reset 1 hour, verification 48 hours). A newer token of the same
 * kind supersedes older ones. Reset signs the person out everywhere. The reset request gives the same
 * answer for known and unknown addresses.
 */
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { authTokens, memberships, sessions, users, type AuthTokenPurpose } from "@/server/db/schema";
import { appBaseUrl } from "@/server/email/links";
import { oneLine } from "@/server/email/templates";
import { hashPassword, randomToken, sha256 } from "@/server/security/crypto";
import { recordAudit } from "./audit";
import { enqueueEmail } from "./email-outbox";
import { DomainError } from "./errors";

export const RESET_TTL_MS = 60 * 60 * 1000;
export const VERIFY_TTL_MS = 48 * 60 * 60 * 1000;
/** At most this many tokens per person per kind in a rolling window: bounds email volume and table growth. */
export const RESET_MAX_PER_HOUR = 3;
export const VERIFY_MAX_PER_DAY = 5;

const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);
export const newPasswordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(200, "Use at most 200 characters.");

const INVALID_RESET = "This reset link is invalid or has expired. Request a new one.";
const INVALID_VERIFY = "This verification link is invalid or has expired. Request a new one from your account.";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Revokes older unused tokens of this kind and returns how many tokens were created within the window. */
async function countRecent(tx: Tx, userId: string, purpose: AuthTokenPurpose, windowMs: number, now: Date): Promise<number> {
  const [counted] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(authTokens)
    .where(and(eq(authTokens.userId, userId), eq(authTokens.purpose, purpose), gt(authTokens.createdAt, new Date(now.getTime() - windowMs))));
  return counted?.n ?? 0;
}

/** Retires older unused tokens. Call it only when a NEW token is about to be issued, never on a refused request. */
async function supersedeAndCount(tx: Tx, userId: string, purpose: AuthTokenPurpose, windowMs: number, now: Date): Promise<number> {
  const before = await countRecent(tx, userId, purpose, windowMs, now);
  await tx
    .update(authTokens)
    .set({ usedAt: now })
    .where(and(eq(authTokens.userId, userId), eq(authTokens.purpose, purpose), isNull(authTokens.usedAt)));
  return before;
}

async function tenantIdsOf(db: Pick<Db, "select">, userId: string): Promise<string[]> {
  const rows = await db
    .select({ tenantId: memberships.tenantId })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.status, "active")))
    .limit(20);
  return rows.map((r) => r.tenantId);
}

/* ------------------------------------------------------------ verification */

export interface VerificationRequest {
  alreadyVerified: boolean;
  /** Queued in the outbox. Says nothing about delivery. */
  queued: boolean;
}

export async function issueEmailVerification(db: Db, userId: string, now = new Date()): Promise<VerificationRequest> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new DomainError("not_found", "Account not found.");
  if (user.emailVerifiedAt) return { alreadyVerified: true, queued: false };
  const token = randomToken(32);
  await db.transaction(async (tx) => {
    const recent = await supersedeAndCount(tx, user.id, "email_verify", 24 * 60 * 60 * 1000, now);
    if (recent >= VERIFY_MAX_PER_DAY) {
      throw new DomainError("rate_limited", "Too many verification emails today. Check your inbox or try again tomorrow.");
    }
    const [row] = await tx
      .insert(authTokens)
      .values({ userId: user.id, purpose: "email_verify", tokenHash: sha256(token), email: user.email, expiresAt: new Date(now.getTime() + VERIFY_TTL_MS) })
      .returning({ id: authTokens.id });
    await enqueueEmail(tx, {
      idempotencyKey: `email_verify:${row!.id}`,
      templateId: "email_verify",
      to: user.email,
      variables: { recipientName: oneLine(user.name), verifyUrl: `${appBaseUrl()}/verify-email/${token}` },
    }, now);
  });
  return { alreadyVerified: false, queued: true };
}

/** Peek (no state change): lets the confirmation page say whether the link can still be used. */
export async function checkTokenUsable(db: Db, purpose: AuthTokenPurpose, token: string, now = new Date()): Promise<boolean> {
  if (!token || token.length > 200) return false;
  const [row] = await db
    .select({ id: authTokens.id })
    .from(authTokens)
    .where(and(eq(authTokens.tokenHash, sha256(token)), eq(authTokens.purpose, purpose), isNull(authTokens.usedAt), gt(authTokens.expiresAt, now)))
    .limit(1);
  return Boolean(row);
}

export async function verifyEmail(db: Db, token: string, now = new Date()): Promise<{ userId: string }> {
  if (!token || token.length > 200) throw new DomainError("validation", INVALID_VERIFY);
  const userId = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(authTokens)
      .set({ usedAt: now })
      .where(and(eq(authTokens.tokenHash, sha256(token)), eq(authTokens.purpose, "email_verify"), isNull(authTokens.usedAt), gt(authTokens.expiresAt, now)))
      .returning({ userId: authTokens.userId, email: authTokens.email });
    if (!claimed) throw new DomainError("validation", INVALID_VERIFY);
    // Only counts while the address is still the one the link was sent to.
    const updated = await tx
      .update(users)
      .set({ emailVerifiedAt: now, updatedAt: now })
      .where(and(eq(users.id, claimed.userId), eq(users.email, claimed.email), isNull(users.emailVerifiedAt)))
      .returning({ id: users.id });
    if (updated.length === 0) {
      const [u] = await tx.select({ v: users.emailVerifiedAt, email: users.email }).from(users).where(eq(users.id, claimed.userId)).limit(1);
      if (!u || u.email !== claimed.email) throw new DomainError("validation", INVALID_VERIFY);
      return claimed.userId; // already verified: idempotent success
    }
    for (const tenantId of await tenantIdsOf(tx, claimed.userId)) {
      await recordAudit(tx as unknown as Db, { tenantId, actorType: "user", actorId: claimed.userId, action: "account.email_verified", targetType: "user", targetId: claimed.userId });
    }
    return claimed.userId;
  });
  return { userId };
}

/* ---------------------------------------------------------- password reset */

/**
 * Always resolves the same way for known and unknown addresses (the caller shows one fixed message).
 * Only a malformed address is reported, which reveals nothing about accounts.
 */
export async function requestPasswordReset(db: Db, emailInput: string, now = new Date()): Promise<void> {
  const parsed = emailSchema.safeParse(emailInput);
  if (!parsed.success) throw new DomainError("validation", "Enter a valid email address.", { email: "Enter a valid email address." });
  const [user] = await db.select().from(users).where(eq(users.email, parsed.data)).limit(1);
  const token = randomToken(32);
  if (!user) {
    sha256(token); // comparable CPU work; the response is identical either way
    return;
  }
  await db.transaction(async (tx) => {
    // Count BEFORE retiring anything: a refused request must not kill the victim's live link (reset-blocking attack).
    if ((await countRecent(tx, user.id, "password_reset", 60 * 60 * 1000, now)) >= RESET_MAX_PER_HOUR) return; // same response, no new mail
    await supersedeAndCount(tx, user.id, "password_reset", 60 * 60 * 1000, now);
    const [row] = await tx
      .insert(authTokens)
      .values({ userId: user.id, purpose: "password_reset", tokenHash: sha256(token), email: user.email, expiresAt: new Date(now.getTime() + RESET_TTL_MS) })
      .returning({ id: authTokens.id });
    await enqueueEmail(tx, {
      idempotencyKey: `password_reset:${row!.id}`,
      templateId: "password_reset",
      to: user.email,
      variables: { recipientName: oneLine(user.name), resetUrl: `${appBaseUrl()}/reset-password/${token}` },
    }, now);
    for (const tenantId of await tenantIdsOf(tx, user.id)) {
      await recordAudit(tx as unknown as Db, { tenantId, actorType: "user", actorId: user.id, action: "account.password_reset_requested", targetType: "user", targetId: user.id });
    }
  });
}

export async function resetPassword(db: Db, token: string, newPassword: string, now = new Date()): Promise<{ userId: string }> {
  const pw = newPasswordSchema.safeParse(newPassword);
  if (!pw.success) throw new DomainError("validation", "Please correct the highlighted fields.", { password: pw.error.issues[0]!.message });
  if (!token || token.length > 200) throw new DomainError("validation", INVALID_RESET);
  const passwordHash = await hashPassword(pw.data);
  const userId = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(authTokens)
      .set({ usedAt: now })
      .where(and(eq(authTokens.tokenHash, sha256(token)), eq(authTokens.purpose, "password_reset"), isNull(authTokens.usedAt), gt(authTokens.expiresAt, now)))
      .returning({ userId: authTokens.userId, email: authTokens.email, id: authTokens.id });
    if (!claimed) throw new DomainError("validation", INVALID_RESET);
    const [user] = await tx
      .update(users)
      .set({
        passwordHash,
        updatedAt: now,
        // Receiving the link proves control of the mailbox.
        emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, ${now.toISOString()}::timestamptz)`,
      })
      // The link only works for the address it was sent to.
      .where(and(eq(users.id, claimed.userId), eq(users.email, claimed.email)))
      .returning({ id: users.id, name: users.name, email: users.email });
    if (!user) throw new DomainError("validation", INVALID_RESET);
    // Everyone signed in as this person is signed out, and every other open reset link dies.
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await tx
      .update(authTokens)
      .set({ usedAt: now })
      .where(and(eq(authTokens.userId, user.id), eq(authTokens.purpose, "password_reset"), isNull(authTokens.usedAt)));
    await enqueueEmail(tx, {
      idempotencyKey: `password_changed:${claimed.id}`,
      templateId: "password_changed",
      to: user.email,
      variables: { recipientName: oneLine(user.name) },
    }, now);
    for (const tenantId of await tenantIdsOf(tx, user.id)) {
      await recordAudit(tx as unknown as Db, { tenantId, actorType: "user", actorId: user.id, action: "account.password_reset_completed", targetType: "user", targetId: user.id });
    }
    return user.id;
  });
  return { userId };
}

