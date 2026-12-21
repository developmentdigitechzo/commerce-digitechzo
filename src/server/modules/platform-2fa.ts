/**
 * Platform staff two-step sign-in (BL-PLT-23): enrolment, second step (authenticator code or one-time recovery
 * code) and the owner's CLI reset. Works on the challenge issued by `platformSignIn` after a correct password.
 *
 * Rules: the challenge is single use and short-lived (5 min to verify, 15 min to enrol); 5 wrong codes end it;
 * the second step shares the platform sign-in limiters (separate keys); a code for a 30-second step that was
 * already accepted for that admin is refused (replay); recovery codes work once and only their sha256 is stored.
 * Audit rows carry action names and short fixed reasons only: never a code, secret or recovery code.
 */
import { and, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { platformAdminChallenges, platformAdminRecoveryCodes, platformAdminSessions, platformAdmins } from "@/server/db/schema";
import { decryptSecret } from "@/server/platform/secret-box";
import { normalizeTotpCode, otpauthUri, verifyTotp } from "@/server/platform/totp";
import { sha256 } from "@/server/security/crypto";
import { platformLoginLimiters, type PlatformLoginLimiters } from "@/server/security/platform-limiters";
import { randomBytes } from "node:crypto";
import { DomainError } from "./errors";
import { createPlatformSessionTx, recordPlatformAudit, shouldAuditBlock } from "./platform-auth";

export const MAX_SECOND_STEP_ATTEMPTS = 5;
export const RECOVERY_CODE_COUNT = 10;
export const TOTP_ISSUER = "DigiTechzo Commerce Staff";
const FINISH_TTL_MS = 5 * 60 * 1000;

const EXPIRED = "Your sign-in step has expired or was already used. Please sign in again with your password.";
const WRONG_CODE = "That code did not work. Each code works once and changes every 30 seconds: enter the newest code from your app.";
const TOO_MANY = "Too many wrong codes. For your safety, please sign in again with your password.";
const RATE_LIMITED = "Too many attempts. Please wait a few minutes and try again.";

type Kind = "verify" | "enrol" | "enrolled";

interface ChallengeRow {
  id: string;
  adminId: string;
  kind: Kind;
  secretEnc: string | null;
  failedAttempts: number;
  email: string;
  totpSecretEnc: string | null;
}

/** Live challenge of an active admin, or null. A disabled admin's challenge is treated as missing. */
async function loadChallenge(db: Db, token: string, kinds: Kind[]): Promise<ChallengeRow | null> {
  if (!token || token.length > 200) return null;
  const [row] = await db
    .select({
      id: platformAdminChallenges.id,
      adminId: platformAdminChallenges.adminId,
      kind: platformAdminChallenges.kind,
      secretEnc: platformAdminChallenges.secretEnc,
      failedAttempts: platformAdminChallenges.failedAttempts,
      email: platformAdmins.email,
      totpSecretEnc: platformAdmins.totpSecretEnc,
    })
    .from(platformAdminChallenges)
    .innerJoin(platformAdmins, eq(platformAdmins.id, platformAdminChallenges.adminId))
    .where(
      and(
        eq(platformAdminChallenges.id, sha256(token)),
        gt(platformAdminChallenges.expiresAt, new Date()),
        inArray(platformAdminChallenges.kind, kinds),
        eq(platformAdmins.status, "active"),
      ),
    )
    .limit(1);
  return (row as ChallengeRow | undefined) ?? null;
}

/** Which second-step page a pending-sign-in cookie belongs on (null = none / expired). */
export async function getPendingSignInKind(db: Db, token: string): Promise<Kind | null> {
  return (await loadChallenge(db, token, ["verify", "enrol", "enrolled"]))?.kind ?? null;
}

/* ------------------------------------------------------------------ recovery codes */

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols, no 0/O/1/I

/** 16 symbols = 80 random bits, shown as XXXX-XXXX-XXXX-XXXX. */
export function generateRecoveryCode(): string {
  const bytes = randomBytes(16);
  let s = "";
  for (const b of bytes) s += CODE_ALPHABET[b & 31];
  return s.match(/.{4}/g)!.join("-");
}

/** Uppercase, drop spaces and dashes. Returns null unless it looks like a recovery code. */
export function normalizeRecoveryCode(input: string): string | null {
  const c = input.replace(/[\s-]/g, "").toUpperCase();
  return c.length === 16 && [...c].every((ch) => CODE_ALPHABET.includes(ch)) ? c : null;
}

export const hashRecoveryCode = (normalized: string) => sha256(`platform-recovery:${normalized}`);

/* ------------------------------------------------------------------ shared helpers */

async function throttle(db: Db, adminId: string, ip: string, limiters: PlatformLoginLimiters): Promise<void> {
  const ipOk = await limiters.perIp.takeAsync(`2fa-ip:${ip}`);
  const adminOk = ipOk ? await limiters.perEmail.takeAsync(`2fa:${adminId}`) : true;
  if (!ipOk || !adminOk) {
    if (shouldAuditBlock(`2fa:${ip}`)) await recordPlatformAudit(db, { adminId, action: "platform.2fa.rate_limited", ip });
    throw new DomainError("rate_limited", RATE_LIMITED);
  }
}

/** Counts a wrong code; the 5th ends the challenge. Always throws. */
async function wrongCode(db: Db, ch: ChallengeRow, reason: string, ip: string): Promise<never> {
  const [row] = await db
    .update(platformAdminChallenges)
    .set({ failedAttempts: sql`${platformAdminChallenges.failedAttempts} + 1` })
    .where(eq(platformAdminChallenges.id, ch.id))
    .returning({ failedAttempts: platformAdminChallenges.failedAttempts });
  await recordPlatformAudit(db, { adminId: ch.adminId, action: "platform.2fa.failed", subject: reason, ip });
  if (!row || row.failedAttempts >= MAX_SECOND_STEP_ATTEMPTS) {
    await db.delete(platformAdminChallenges).where(eq(platformAdminChallenges.id, ch.id));
    throw new DomainError("unauthenticated", TOO_MANY);
  }
  throw new DomainError("unauthenticated", WRONG_CODE);
}

const cleanIp = (ip: string) => (ip || "unknown").slice(0, 64);
const asString = (v: unknown) => (typeof v === "string" ? v.slice(0, 64) : "");

/* ------------------------------------------------------------------ enrolment */

export type EnrolmentView =
  | { state: "enrol"; email: string; secret: string; otpauthUri: string }
  | { state: "enrolled" };

/**
 * What the enrolment page shows. The candidate secret is readable only while the enrolment challenge is open and only
 * with that browser's cookie; once confirmed it is never shown again.
 */
export async function getEnrolmentView(db: Db, token: string): Promise<EnrolmentView | null> {
  const ch = await loadChallenge(db, token, ["enrol", "enrolled"]);
  if (!ch) return null;
  if (ch.kind === "enrolled") return { state: "enrolled" };
  if (!ch.secretEnc) return null;
  const secret = decryptSecret(ch.secretEnc, ch.adminId);
  return { state: "enrol", email: ch.email, secret, otpauthUri: otpauthUri({ secret, account: ch.email, issuer: TOTP_ISSUER }) };
}

/**
 * Confirms the first code: turns two-step on for the admin and returns 10 recovery codes, ONCE. The challenge moves
 * to `enrolled`; the session is created by `finishPlatformEnrolment` after the admin confirms they saved the codes.
 */
export async function confirmPlatformEnrolment(
  db: Db,
  input: { token: string; code: unknown; ip: string },
  limiters: PlatformLoginLimiters = platformLoginLimiters,
  now: () => number = Date.now,
): Promise<{ recoveryCodes: string[] }> {
  const ip = cleanIp(input.ip);
  const ch = await loadChallenge(db, input.token, ["enrol"]);
  if (!ch || !ch.secretEnc) throw new DomainError("unauthenticated", EXPIRED);
  await throttle(db, ch.adminId, ip, limiters);
  const secret = decryptSecret(ch.secretEnc, ch.adminId);
  const step = verifyTotp(secret, asString(input.code), now());
  if (step === null) return wrongCode(db, ch, "enrol_wrong_code", ip);

  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
  const ok = await db.transaction(async (tx) => {
    // Single use: only the first confirm of this challenge wins.
    const [moved] = await tx
      .update(platformAdminChallenges)
      .set({ kind: "enrolled", secretEnc: null, failedAttempts: 0, expiresAt: new Date(now() + FINISH_TTL_MS) })
      .where(and(eq(platformAdminChallenges.id, ch.id), eq(platformAdminChallenges.kind, "enrol")))
      .returning({ id: platformAdminChallenges.id });
    if (!moved) return false;
    const [admin] = await tx
      .update(platformAdmins)
      .set({ totpSecretEnc: ch.secretEnc, totpEnabledAt: new Date(now()), totpLastStep: step })
      .where(and(eq(platformAdmins.id, ch.adminId), eq(platformAdmins.status, "active"), isNull(platformAdmins.totpEnabledAt)))
      .returning({ id: platformAdmins.id });
    if (!admin) return false;
    await tx.delete(platformAdminRecoveryCodes).where(eq(platformAdminRecoveryCodes.adminId, ch.adminId));
    await tx
      .insert(platformAdminRecoveryCodes)
      .values(codes.map((c) => ({ adminId: ch.adminId, codeHash: hashRecoveryCode(normalizeRecoveryCode(c)!) })));
    await recordPlatformAudit(tx as unknown as Db, { adminId: ch.adminId, action: "platform.2fa.enrolled", ip });
    return true;
  });
  if (!ok) throw new DomainError("unauthenticated", EXPIRED);
  return { recoveryCodes: codes };
}

/** After the recovery codes were shown: consume the challenge and create the session. */
export async function finishPlatformEnrolment(db: Db, input: { token: string; ip: string }): Promise<{ token: string; expiresAt: Date }> {
  const ip = cleanIp(input.ip);
  const ch = await loadChallenge(db, input.token, ["enrolled"]);
  if (!ch) throw new DomainError("unauthenticated", EXPIRED);
  const session = await db.transaction(async (tx) => {
    const [gone] = await tx
      .delete(platformAdminChallenges)
      .where(and(eq(platformAdminChallenges.id, ch.id), eq(platformAdminChallenges.kind, "enrolled")))
      .returning({ id: platformAdminChallenges.id });
    if (!gone) return null;
    return createPlatformSessionTx(tx as unknown as Db, ch.adminId, ip);
  });
  if (!session) throw new DomainError("unauthenticated", EXPIRED);
  return session;
}

/* ------------------------------------------------------------------ second step */

/**
 * Step 2 of 2 for an enrolled admin. Accepts a 6-digit authenticator code or a recovery code. On success the
 * challenge is consumed and the 8-hour session is created.
 */
export async function verifyPlatformSecondStep(
  db: Db,
  input: { token: string; code: unknown; ip: string },
  limiters: PlatformLoginLimiters = platformLoginLimiters,
  now: () => number = Date.now,
): Promise<{ token: string; expiresAt: Date; usedRecoveryCode: boolean; recoveryCodesLeft: number | null }> {
  const ip = cleanIp(input.ip);
  const ch = await loadChallenge(db, input.token, ["verify"]);
  if (!ch || !ch.totpSecretEnc) throw new DomainError("unauthenticated", EXPIRED);
  await throttle(db, ch.adminId, ip, limiters);

  const raw = asString(input.code);
  const totp = normalizeTotpCode(raw);
  const recovery = totp ? null : normalizeRecoveryCode(raw);
  if (!totp && !recovery) return wrongCode(db, ch, "malformed_code", ip);

  let step: number | null = null;
  if (totp) {
    step = verifyTotp(decryptSecret(ch.totpSecretEnc, ch.adminId), totp, now());
    if (step === null) return wrongCode(db, ch, "wrong_code", ip);
  }

  type Outcome = { ok: true; token: string; expiresAt: Date } | { ok: false; reason: "expired" | "replay" | "wrong_recovery_code" };
  const outcome: Outcome = await db.transaction(async (tx): Promise<Outcome> => {
    const [gone] = await tx
      .delete(platformAdminChallenges)
      .where(and(eq(platformAdminChallenges.id, ch.id), eq(platformAdminChallenges.kind, "verify")))
      .returning({ id: platformAdminChallenges.id });
    if (!gone) return { ok: false, reason: "expired" };
    if (step !== null) {
      // Atomic replay guard: only a step newer than the last accepted one moves the marker.
      const [moved] = await tx
        .update(platformAdmins)
        .set({ totpLastStep: step })
        .where(and(eq(platformAdmins.id, ch.adminId), or(isNull(platformAdmins.totpLastStep), lt(platformAdmins.totpLastStep, step))))
        .returning({ id: platformAdmins.id });
      if (!moved) throw new ReplayOrWrong("replay");
    } else {
      const [used] = await tx
        .update(platformAdminRecoveryCodes)
        .set({ usedAt: new Date(now()) })
        .where(
          and(
            eq(platformAdminRecoveryCodes.adminId, ch.adminId),
            eq(platformAdminRecoveryCodes.codeHash, hashRecoveryCode(recovery!)),
            isNull(platformAdminRecoveryCodes.usedAt),
          ),
        )
        .returning({ id: platformAdminRecoveryCodes.id });
      if (!used) throw new ReplayOrWrong("wrong_recovery_code");
      await recordPlatformAudit(tx as unknown as Db, { adminId: ch.adminId, action: "platform.2fa.recovery_code_used", ip });
    }
    const s = await createPlatformSessionTx(tx as unknown as Db, ch.adminId, ip);
    return { ok: true, ...s };
  }).catch((e: unknown) => {
    // Throwing rolls the transaction back, so the challenge survives and the wrong attempt is counted below.
    if (e instanceof ReplayOrWrong) return { ok: false as const, reason: e.reason };
    throw e;
  });

  if (!outcome.ok) {
    if (outcome.reason === "expired") throw new DomainError("unauthenticated", EXPIRED);
    return wrongCode(db, ch, outcome.reason, ip);
  }
  let left: number | null = null;
  if (recovery) {
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(platformAdminRecoveryCodes)
      .where(and(eq(platformAdminRecoveryCodes.adminId, ch.adminId), isNull(platformAdminRecoveryCodes.usedAt)));
    left = Number(r?.n ?? 0);
  }
  return { token: outcome.token, expiresAt: outcome.expiresAt, usedRecoveryCode: Boolean(recovery), recoveryCodesLeft: left };
}

class ReplayOrWrong extends Error {
  constructor(readonly reason: "replay" | "wrong_recovery_code") {
    super(reason);
  }
}

/* ------------------------------------------------------------------ reset (CLI only) */

/**
 * Turns two-step off for one admin so they enrol again at their next sign-in. Ends all their sessions and open
 * challenges and deletes their recovery codes. There is deliberately no route or action for this: only
 * `scripts/reset-platform-admin-2fa.ts`, run by the owner on the server.
 */
export async function resetPlatformAdminTwoStep(db: Db, emailInput: string): Promise<{ adminId: string; sessionsEnded: number }> {
  const email = emailInput.trim().toLowerCase();
  const [admin] = await db.select({ id: platformAdmins.id }).from(platformAdmins).where(eq(platformAdmins.email, email)).limit(1);
  if (!admin) throw new DomainError("not_found", "No platform admin has that email.");
  return db.transaction(async (tx) => {
    await tx.update(platformAdmins).set({ totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null }).where(eq(platformAdmins.id, admin.id));
    await tx.delete(platformAdminRecoveryCodes).where(eq(platformAdminRecoveryCodes.adminId, admin.id));
    await tx.delete(platformAdminChallenges).where(eq(platformAdminChallenges.adminId, admin.id));
    const ended = await tx.delete(platformAdminSessions).where(eq(platformAdminSessions.adminId, admin.id)).returning({ id: platformAdminSessions.id });
    await recordPlatformAudit(tx as unknown as Db, { adminId: admin.id, action: "platform.2fa.reset", subject: "cli" });
    return { adminId: admin.id, sessionsEnded: ended.length };
  });
}
