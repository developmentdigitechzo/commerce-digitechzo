/**
 * Platform super-admin identity (DigiTechzo staff). Entirely separate from merchant accounts: own tables, own
 * cookie, own 8-hour absolute sessions. No default credentials and no public sign-up: the first admin is created
 * only by `scripts/create-platform-admin.ts`.
 *
 * Sign-in is two steps (BL-PLT-23): a correct password only yields a short-lived, single-use challenge
 * (`platform_admin_challenges`); a session is created only after a valid authenticator code or recovery code
 * (`platform-2fa.ts`). An admin without two-step set up is sent to enrolment and cannot open the portal.
 */
import { and, eq, gt, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { platformAdminChallenges, platformAdminSessions, platformAdmins, platformAuditLogs } from "@/server/db/schema";
import type { PlatformContext, PlatformRole } from "@/server/platform/permissions";
import { platformRoles } from "@/server/platform/permissions";
import { encryptSecret } from "@/server/platform/secret-box";
import { generateTotpSecret } from "@/server/platform/totp";
import { hashPassword, randomToken, sha256, verifyPassword } from "@/server/security/crypto";
import { platformLoginLimiters, type PlatformLoginLimiters } from "@/server/security/platform-limiters";
import { DomainError } from "./errors";
import { zodFieldErrors } from "./validation";

export const PLATFORM_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
/** Time to type the code after a correct password. */
export const PLATFORM_VERIFY_TTL_MS = 5 * 60 * 1000;
/** Enrolment needs time to install an app and scan the key. */
export const PLATFORM_ENROL_TTL_MS = 15 * 60 * 1000;
const INVALID_LOGIN = "The email or password is incorrect.";
const RATE_LIMITED = "Too many attempts. Please wait a few minutes and try again.";

const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const platformAdminSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(1, "Enter a name.").max(120),
  password: z.string().min(12, "Use at least 12 characters.").max(200),
  role: z.enum(platformRoles).default("platform_support_readonly"),
});

/* ------------------------------------------------------------------ audit */

export interface PlatformAuditEntry {
  adminId: string | null;
  action: string;
  targetTenantId?: string | null;
  subject?: string | null;
  ip?: string | null;
}

/** Names only. Never a password, token or free-form payload: the table has no column that could hold one. */
export async function recordPlatformAudit(db: Pick<Db, "insert">, e: PlatformAuditEntry): Promise<void> {
  await db.insert(platformAuditLogs).values({
    adminId: e.adminId,
    action: e.action,
    targetTenantId: e.targetTenantId ?? null,
    subject: e.subject ?? null,
    ip: e.ip ? e.ip.slice(0, 64) : null,
  });
}

/* --------------------------------------------------------------- creation */

/** Used by the CLI script only; there is no route or action that creates an admin. */
export async function createPlatformAdmin(
  db: Db,
  input: { email: string; name: string; password: string; role?: PlatformRole },
): Promise<{ id: string; email: string; role: PlatformRole }> {
  const parsed = platformAdminSchema.safeParse(input);
  if (!parsed.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  const d = parsed.data;
  const duplicate = () => new DomainError("conflict", "A platform admin with this email already exists.");
  const [existing] = await db.select({ id: platformAdmins.id }).from(platformAdmins).where(eq(platformAdmins.email, d.email)).limit(1);
  if (existing) throw duplicate();
  try {
    const [row] = await db
      .insert(platformAdmins)
      .values({ email: d.email, name: d.name, passwordHash: await hashPassword(d.password), role: d.role })
      .returning({ id: platformAdmins.id, email: platformAdmins.email });
    return { id: row!.id, email: row!.email, role: d.role };
  } catch (e) {
    if ((e as { code?: unknown }).code === "23505" || (e as { cause?: { code?: unknown } }).cause?.code === "23505") throw duplicate();
    throw e;
  }
}

/* ---------------------------------------------------------------- sign-in */

/** One audit row per IP per minute for blocked attempts, so a flood cannot also flood the audit table. */
const lastBlockedAudit = new Map<string, number>();
export function shouldAuditBlock(ip: string, now = Date.now()): boolean {
  const last = lastBlockedAudit.get(ip);
  if (last !== undefined && now - last < 60_000) return false;
  if (lastBlockedAudit.size >= 1000) lastBlockedAudit.delete(lastBlockedAudit.keys().next().value as string);
  lastBlockedAudit.set(ip, now);
  return true;
}

export interface PlatformChallengeIssued {
  /** Raw challenge token for the pending-sign-in cookie (only its sha256 is stored). */
  token: string;
  expiresAt: Date;
  adminId: string;
  /** verify: enter a code; enrol: set up two-step first. */
  next: "verify" | "enrol";
}

/** Step 1 of 2. A correct password never creates a session on its own. */
export async function platformSignIn(
  db: Db,
  input: { email: string; password: string; ip: string },
  limiters: PlatformLoginLimiters = platformLoginLimiters,
): Promise<PlatformChallengeIssued> {
  const ip = (input.ip || "unknown").slice(0, 64);
  const rawEmail = typeof input.email === "string" ? input.email : "";
  const email = rawEmail.trim().toLowerCase().slice(0, 254);
  const subject = sha256(email).slice(0, 16);
  const password = typeof input.password === "string" ? input.password : "";

  // Throttle BEFORE any scrypt work so guessing and CPU/memory exhaustion are both bounded.
  // Only a real staff email gets its own bucket; every other (junk) email shares one. That keeps the table tiny, so
  // flooding it with made-up emails can never push a real admin's lockout bucket out of memory.
  const [known] = await db.select({ id: platformAdmins.id }).from(platformAdmins).where(eq(platformAdmins.email, email)).limit(1);
  const ipOk = await limiters.perIp.takeAsync(`ip:${ip}`);
  const globalOk = ipOk && limiters.global ? await limiters.global.takeAsync("all") : true;
  const emailOk = ipOk && globalOk ? await limiters.perEmail.takeAsync(known ? `email:${subject}` : "email:unknown") : true;
  if (!ipOk || !globalOk || !emailOk) {
    if (shouldAuditBlock(ip)) await recordPlatformAudit(db, { adminId: null, action: "platform.login.rate_limited", subject, ip });
    throw new DomainError("rate_limited", RATE_LIMITED);
  }

  const failed = async (adminId: string | null): Promise<never> => {
    await recordPlatformAudit(db, { adminId, action: "platform.login.failed", subject: adminId ? null : subject, ip });
    throw new DomainError("unauthenticated", INVALID_LOGIN);
  };

  const parsed = emailSchema.safeParse(email);
  if (!parsed.success || password.length === 0 || password.length > 200) {
    await hashPassword(password.slice(0, 200) || "x"); // same cost as a real attempt
    return failed(null);
  }
  const [admin] = await db.select().from(platformAdmins).where(eq(platformAdmins.email, parsed.data)).limit(1);
  if (!admin || admin.status !== "active") {
    await hashPassword(password); // comparable time: no timing oracle on which staff emails exist
    return failed(admin?.id ?? null);
  }
  if (!(await verifyPassword(password, admin.passwordHash))) return failed(admin.id);

  // Correct password: issue the second-step challenge. No session yet.
  const enrolled = Boolean(admin.totpSecretEnc && admin.totpEnabledAt);
  const kind = enrolled ? "verify" : "enrol";
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + (enrolled ? PLATFORM_VERIFY_TTL_MS : PLATFORM_ENROL_TTL_MS));
  const secretEnc = enrolled ? null : encryptSecret(generateTotpSecret(), admin.id);
  await db.transaction(async (tx) => {
    // One open challenge per admin: a new password sign-in replaces any earlier one.
    await tx.delete(platformAdminChallenges).where(eq(platformAdminChallenges.adminId, admin.id));
    await tx.insert(platformAdminChallenges).values({ id: sha256(token), adminId: admin.id, kind, secretEnc, expiresAt });
    await recordPlatformAudit(tx as unknown as Db, { adminId: admin.id, action: "platform.login.password_accepted", ip });
    await tx.execute(
      sql`delete from platform_admin_challenges where id in (select id from platform_admin_challenges where expires_at < now() limit 100)`,
    );
  });
  return { token, expiresAt, adminId: admin.id, next: enrolled ? "verify" : "enrol" };
}

/**
 * Creates the real 8-hour session. Only called after the second step succeeded (platform-2fa.ts), inside the
 * caller's transaction.
 */
export async function createPlatformSessionTx(tx: Db, adminId: string, ip: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + PLATFORM_SESSION_TTL_MS);
  await tx.insert(platformAdminSessions).values({ id: sha256(token), adminId, expiresAt });
  await tx.update(platformAdmins).set({ lastLoginAt: new Date() }).where(eq(platformAdmins.id, adminId));
  await recordPlatformAudit(tx, { adminId, action: "platform.login.succeeded", ip });
  // Bounded housekeeping: drop up to 100 expired sessions.
  await tx.execute(
    sql`delete from platform_admin_sessions where id in (select id from platform_admin_sessions where expires_at < now() limit 100)`,
  );
  return { token, expiresAt };
}

/** Deletes the session row (logout is real, not just a cleared cookie) and audits it. */
export async function platformSignOut(db: Db, token: string): Promise<void> {
  const id = sha256(token);
  const [row] = await db.delete(platformAdminSessions).where(eq(platformAdminSessions.id, id)).returning({ adminId: platformAdminSessions.adminId });
  if (row) await recordPlatformAudit(db, { adminId: row.adminId, action: "platform.logout" });
}

/**
 * Resolves a raw token to a platform context. Only `platform_admin_sessions` is consulted, so a merchant session
 * token can never match. The admin row is re-read every time so disabling an admin takes effect immediately.
 * The expiry is absolute: nothing here extends it. An admin without two-step sign-in set up (never enrolled, or reset
 * by the owner) has no valid session at all.
 */
export async function resolvePlatformSession(db: Db, token: string): Promise<PlatformContext | null> {
  if (!token || token.length > 200) return null;
  const [row] = await db
    .select({ adminId: platformAdmins.id, email: platformAdmins.email, role: platformAdmins.role })
    .from(platformAdminSessions)
    .innerJoin(platformAdmins, eq(platformAdmins.id, platformAdminSessions.adminId))
    .where(
      and(
        eq(platformAdminSessions.id, sha256(token)),
        gt(platformAdminSessions.expiresAt, new Date()),
        eq(platformAdmins.status, "active"),
        isNotNull(platformAdmins.totpEnabledAt),
      ),
    )
    .limit(1);
  if (!row) return null;
  if (!(platformRoles as readonly string[]).includes(row.role)) return null;
  return { adminId: row.adminId, email: row.email, role: row.role as PlatformRole };
}

