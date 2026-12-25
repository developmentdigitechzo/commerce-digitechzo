import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { platformAdminChallenges, platformAdminRecoveryCodes, platformAdminSessions, platformAdmins, platformAuditLogs } from "@/server/db/schema";
import { createPlatformAdmin, platformSignIn, resolvePlatformSession } from "@/server/modules/platform-auth";
import {
  MAX_SECOND_STEP_ATTEMPTS,
  confirmPlatformEnrolment,
  finishPlatformEnrolment,
  getEnrolmentView,
  getPendingSignInKind,
  verifyPlatformSecondStep,
} from "@/server/modules/platform-2fa";
import { getPlatformOverview, listPlatformActivity } from "@/server/modules/platform-admin";
import { decryptSecret } from "@/server/platform/secret-box";
import { totpCode, totpCodeAtStep, totpStep } from "@/server/platform/totp";
import { RateLimiter } from "@/server/security/rate-limit";
import { sha256 } from "@/server/security/crypto";
import { resetAdminTwoStep } from "../../scripts/reset-platform-admin-2fa";
import { freshDb } from "../helpers";
import { knownSecrets, nextClock, roomyLimiters, signInWith2fa } from "../platform-2fa-helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const PASSWORD = "Correct-Horse-Battery-9";
const IP = "198.51.100.20";
let n = 0;

async function newAdmin(role: "platform_owner" | "platform_support_readonly" = "platform_owner") {
  const email = `tfa${++n}-${Date.now()}@example.test`;
  const a = await createPlatformAdmin(db, { email, name: "Staff", password: PASSWORD, role });
  return { email, id: a.id };
}

/** Enrolled admin plus a fresh `verify` challenge token. */
async function enrolledWithChallenge(role?: "platform_owner" | "platform_support_readonly") {
  const { email, id } = await newAdmin(role);
  const first = await signInWith2fa(db, email, PASSWORD, IP);
  const c = await platformSignIn(db, { email, password: PASSWORD, ip: IP }, roomyLimiters());
  expect(c.next).toBe("verify");
  return { email, id, token: c.token, secret: knownSecrets.get(email)!, recoveryCodes: first.recoveryCodes };
}

const audits = async (adminId: string) =>
  (await db.select().from(platformAuditLogs).where(eq(platformAuditLogs.adminId, adminId))).map((r) => ({ action: r.action, subject: r.subject }));

describe("enrolment", () => {
  it("password alone never creates a session; a new admin must enrol, then gets 10 one-time recovery codes", async () => {
    const { email, id } = await newAdmin();
    const c = await platformSignIn(db, { email, password: PASSWORD, ip: IP }, roomyLimiters());
    expect(c.next).toBe("enrol");
    // The challenge token is not a session.
    expect(await resolvePlatformSession(db, c.token)).toBeNull();
    expect(await db.select().from(platformAdminSessions).where(eq(platformAdminSessions.adminId, id))).toHaveLength(0);
    expect(await getPendingSignInKind(db, c.token)).toBe("enrol");

    const view = await getEnrolmentView(db, c.token);
    if (view?.state !== "enrol") throw new Error("expected enrol view");
    expect(view.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(view.otpauthUri).toContain(`secret=${view.secret}`);

    // Stored encrypted, never in plain text.
    const [ch] = await db.select().from(platformAdminChallenges).where(eq(platformAdminChallenges.id, sha256(c.token)));
    expect(ch!.secretEnc).toBeTruthy();
    expect(ch!.secretEnc).not.toContain(view.secret);

    // Wrong code first.
    const clock = nextClock();
    await expect(confirmPlatformEnrolment(db, { token: c.token, code: "000000", ip: IP }, roomyLimiters(), clock)).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const { recoveryCodes } = await confirmPlatformEnrolment(db, { token: c.token, code: totpCode(view.secret, clock()), ip: IP }, roomyLimiters(), clock);
    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);

    const [row] = await db.select().from(platformAdmins).where(eq(platformAdmins.id, id));
    expect(row!.totpEnabledAt).toBeTruthy();
    expect(row!.totpSecretEnc).not.toContain(view.secret);
    expect(decryptSecret(row!.totpSecretEnc!, id)).toBe(view.secret);
    expect(row!.totpLastStep).toBe(totpStep(clock()));

    // Only hashes of the recovery codes are stored.
    const stored = await db.select().from(platformAdminRecoveryCodes).where(eq(platformAdminRecoveryCodes.adminId, id));
    expect(stored).toHaveLength(10);
    const dump = JSON.stringify(stored);
    for (const rc of recoveryCodes) {
      expect(dump).not.toContain(rc);
      expect(dump).not.toContain(rc.replace(/-/g, ""));
    }

    // The secret is never shown again, and confirming twice does nothing.
    expect(await getEnrolmentView(db, c.token)).toEqual({ state: "enrolled" });
    await expect(confirmPlatformEnrolment(db, { token: c.token, code: totpCode(view.secret, clock()), ip: IP }, roomyLimiters(), clock)).rejects.toMatchObject({
      code: "unauthenticated",
    });
    // Still no session until the admin confirms they saved the codes.
    expect(await db.select().from(platformAdminSessions).where(eq(platformAdminSessions.adminId, id))).toHaveLength(0);
    const s = await finishPlatformEnrolment(db, { token: c.token, ip: IP });
    expect((await resolvePlatformSession(db, s.token))?.adminId).toBe(id);
    // Single use.
    await expect(finishPlatformEnrolment(db, { token: c.token, ip: IP })).rejects.toMatchObject({ code: "unauthenticated" });

    const actions = (await audits(id)).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["platform.login.password_accepted", "platform.2fa.failed", "platform.2fa.enrolled", "platform.login.succeeded"]));
  });

  it("an enrolment challenge cannot be used for the code step and the reverse", async () => {
    const { email } = await newAdmin();
    const c = await platformSignIn(db, { email, password: PASSWORD, ip: IP }, roomyLimiters());
    await expect(verifyPlatformSecondStep(db, { token: c.token, code: "123456", ip: IP }, roomyLimiters())).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(finishPlatformEnrolment(db, { token: c.token, ip: IP })).rejects.toMatchObject({ code: "unauthenticated" });
    const e = await enrolledWithChallenge();
    expect(await getEnrolmentView(db, e.token)).toBeNull();
    await expect(confirmPlatformEnrolment(db, { token: e.token, code: totpCode(e.secret, Date.now()), ip: IP }, roomyLimiters())).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("a session from before two-step existed (or after a reset) no longer opens the portal", async () => {
    const { id, email } = await newAdmin();
    const s = await signInWith2fa(db, email, PASSWORD, IP);
    expect(await resolvePlatformSession(db, s.token)).not.toBeNull();
    await db.update(platformAdmins).set({ totpEnabledAt: null }).where(eq(platformAdmins.id, id));
    expect(await resolvePlatformSession(db, s.token)).toBeNull();
  });
});

describe("second step", () => {
  it("a fresh code signs in; the challenge is single use and only its hash is stored", async () => {
    const { id, token, secret } = await enrolledWithChallenge();
    const [ch] = await db.select().from(platformAdminChallenges).where(eq(platformAdminChallenges.id, sha256(token)));
    expect(ch!.kind).toBe("verify");
    expect(JSON.stringify(ch)).not.toContain(token);
    const ttl = ch!.expiresAt.getTime() - ch!.createdAt.getTime();
    expect(Math.abs(ttl - 5 * 60 * 1000)).toBeLessThan(5000);

    const clock = nextClock();
    const s = await verifyPlatformSecondStep(db, { token, code: totpCode(secret, clock()), ip: IP }, roomyLimiters(), clock);
    expect((await resolvePlatformSession(db, s.token))?.adminId).toBe(id);
    expect(s.usedRecoveryCode).toBe(false);
    await expect(
      verifyPlatformSecondStep(db, { token, code: totpCodeAtStep(secret, totpStep(clock()) + 1), ip: IP }, roomyLimiters(), clock),
    ).rejects.toMatchObject({ code: "unauthenticated", message: expect.stringMatching(/expired or was already used/) });
  });

  it("an expired challenge is refused", async () => {
    const { token, secret } = await enrolledWithChallenge();
    await db.update(platformAdminChallenges).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(platformAdminChallenges.id, sha256(token)));
    const clock = nextClock();
    await expect(verifyPlatformSecondStep(db, { token, code: totpCode(secret, clock()), ip: IP }, roomyLimiters(), clock)).rejects.toMatchObject({
      code: "unauthenticated",
      message: expect.stringMatching(/expired/),
    });
    expect(await getPendingSignInKind(db, token)).toBeNull();
  });

  it("refuses a replayed code, and any code for a step at or before the last accepted one", async () => {
    const { id, email, token, secret } = await enrolledWithChallenge();
    const clock = nextClock();
    const code = totpCode(secret, clock());
    await verifyPlatformSecondStep(db, { token, code, ip: IP }, roomyLimiters(), clock);

    // Same code, same moment, new password sign-in: refused as a replay.
    const c2 = await platformSignIn(db, { email, password: PASSWORD, ip: IP }, roomyLimiters());
    await expect(verifyPlatformSecondStep(db, { token: c2.token, code, ip: IP }, roomyLimiters(), clock)).rejects.toMatchObject({ code: "unauthenticated" });
    // The previous step's code (still inside the clock-drift window) is refused too.
    const prev = totpCodeAtStep(secret, totpStep(clock()) - 1);
    await expect(verifyPlatformSecondStep(db, { token: c2.token, code: prev, ip: IP }, roomyLimiters(), clock)).rejects.toMatchObject({ code: "unauthenticated" });
    // The replay rolled back: the challenge survived and the next step's code works.
    const next = totpCodeAtStep(secret, totpStep(clock()) + 1);
    await expect(verifyPlatformSecondStep(db, { token: c2.token, code: next, ip: IP }, roomyLimiters(), clock)).resolves.toBeTruthy();
    const reasons = (await audits(id)).filter((a) => a.action === "platform.2fa.failed").map((a) => a.subject);
    expect(reasons).toEqual(expect.arrayContaining(["replay"]));
  });

  it("two concurrent submissions of the same code produce at most one session", async () => {
    const { id, email, secret } = await enrolledWithChallenge();
    const a = await platformSignIn(db, { email, password: PASSWORD, ip: IP }, roomyLimiters());
    const clock = nextClock();
    const code = totpCode(secret, clock());
    const before = (await db.select().from(platformAdminSessions).where(eq(platformAdminSessions.adminId, id))).length;
    const results = await Promise.allSettled([
      verifyPlatformSecondStep(db, { token: a.token, code, ip: IP }, roomyLimiters(), clock),
      verifyPlatformSecondStep(db, { token: a.token, code, ip: IP }, roomyLimiters(), clock),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const after = (await db.select().from(platformAdminSessions).where(eq(platformAdminSessions.adminId, id))).length;
    expect(after - before).toBe(1);
  });

  it("recovery codes work once each and are audited without the code", async () => {
    const { id, email, token, recoveryCodes } = await enrolledWithChallenge();
    const rc = recoveryCodes[3]!;
    const s = await verifyPlatformSecondStep(db, { token, code: rc.toLowerCase(), ip: IP }, roomyLimiters());
    expect(s.usedRecoveryCode).toBe(true);
    expect(s.recoveryCodesLeft).toBe(9);
    expect(await resolvePlatformSession(db, s.token)).not.toBeNull();

    const c2 = await platformSignIn(db, { email, password: PASSWORD, ip: IP }, roomyLimiters());
    await expect(verifyPlatformSecondStep(db, { token: c2.token, code: rc, ip: IP }, roomyLimiters())).rejects.toMatchObject({ code: "unauthenticated" });
    // Another admin's code does not work here.
    const other = await enrolledWithChallenge();
    await expect(verifyPlatformSecondStep(db, { token: c2.token, code: other.recoveryCodes[0]!, ip: IP }, roomyLimiters())).rejects.toMatchObject({
      code: "unauthenticated",
    });
    await expect(verifyPlatformSecondStep(db, { token: c2.token, code: recoveryCodes[4]!, ip: IP }, roomyLimiters())).resolves.toMatchObject({
      recoveryCodesLeft: 8,
    });

    const rows = await db.select().from(platformAuditLogs).where(eq(platformAuditLogs.adminId, id));
    expect(rows.filter((r) => r.action === "platform.2fa.recovery_code_used")).toHaveLength(2);
    const dump = JSON.stringify(rows);
    for (const c of recoveryCodes) expect(dump).not.toContain(c.replace(/-/g, ""));
    expect(dump).not.toContain(knownSecrets.get(email)!);
  });

  it(`${MAX_SECOND_STEP_ATTEMPTS} wrong codes end the challenge, even if the right code comes next`, async () => {
    const { token, secret } = await enrolledWithChallenge();
    for (let i = 0; i < MAX_SECOND_STEP_ATTEMPTS - 1; i++) {
      await expect(verifyPlatformSecondStep(db, { token, code: "000000", ip: IP }, roomyLimiters())).rejects.toMatchObject({
        message: expect.stringMatching(/did not work/),
      });
    }
    await expect(verifyPlatformSecondStep(db, { token, code: "not a code", ip: IP }, roomyLimiters())).rejects.toMatchObject({
      message: expect.stringMatching(/Too many wrong codes/),
    });
    const clock = nextClock();
    await expect(verifyPlatformSecondStep(db, { token, code: totpCode(secret, clock()), ip: IP }, roomyLimiters(), clock)).rejects.toMatchObject({
      message: expect.stringMatching(/expired/),
    });
  });

  it("is rate limited per IP and per admin with the platform limiters, and the block is audited", async () => {
    const { id, email, token, secret } = await enrolledWithChallenge();
    const lim = { perIp: new RateLimiter(2, 0.0001), perEmail: new RateLimiter(1000, 1000) };
    await verifyPlatformSecondStep(db, { token, code: "000000", ip: "192.0.2.77" }, lim).catch(() => undefined);
    await verifyPlatformSecondStep(db, { token, code: "000000", ip: "192.0.2.77" }, lim).catch(() => undefined);
    const clock = nextClock();
    await expect(verifyPlatformSecondStep(db, { token, code: totpCode(secret, clock()), ip: "192.0.2.77" }, lim, clock)).rejects.toMatchObject({
      code: "rate_limited",
    });
    // Per admin, across IPs.
    const c2 = await platformSignIn(db, { email, password: PASSWORD, ip: IP }, roomyLimiters());
    const lim2 = { perIp: new RateLimiter(1000, 1000), perEmail: new RateLimiter(1, 0.0001) };
    await verifyPlatformSecondStep(db, { token: c2.token, code: "000000", ip: "192.0.2.80" }, lim2).catch(() => undefined);
    await expect(verifyPlatformSecondStep(db, { token: c2.token, code: totpCode(secret, clock()), ip: "192.0.2.81" }, lim2, clock)).rejects.toMatchObject({
      code: "rate_limited",
    });
    expect((await audits(id)).some((a) => a.action === "platform.2fa.rate_limited")).toBe(true);
  });

  it("an admin disabled mid-flow cannot finish the second step or enrolment", async () => {
    const { id, token, secret } = await enrolledWithChallenge();
    await db.update(platformAdmins).set({ status: "disabled" }).where(eq(platformAdmins.id, id));
    const clock = nextClock();
    await expect(verifyPlatformSecondStep(db, { token, code: totpCode(secret, clock()), ip: IP }, roomyLimiters(), clock)).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(await db.select().from(platformAdminSessions).where(and(eq(platformAdminSessions.adminId, id)))).toHaveLength(1); // only the first sign-in

    const fresh = await newAdmin();
    const c = await platformSignIn(db, { email: fresh.email, password: PASSWORD, ip: IP }, roomyLimiters());
    const view = await getEnrolmentView(db, c.token);
    if (view?.state !== "enrol") throw new Error("expected enrol view");
    await db.update(platformAdmins).set({ status: "disabled" }).where(eq(platformAdmins.id, fresh.id));
    expect(await getEnrolmentView(db, c.token)).toBeNull();
    await expect(confirmPlatformEnrolment(db, { token: c.token, code: totpCode(view.secret, Date.now()), ip: IP }, roomyLimiters())).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const [row] = await db.select().from(platformAdmins).where(eq(platformAdmins.id, fresh.id));
    expect(row!.totpEnabledAt).toBeNull();
  });

  it("the read-only support role goes through the same two steps and keeps its limited permissions", async () => {
    const { email, id } = await newAdmin("platform_support_readonly");
    const s = await signInWith2fa(db, email, PASSWORD, IP);
    const ctx = await resolvePlatformSession(db, s.token);
    expect(ctx).toMatchObject({ adminId: id, role: "platform_support_readonly" });
    await expect(getPlatformOverview(db, ctx!)).resolves.toBeTruthy();
    await expect(listPlatformActivity(db, ctx!)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("a new password sign-in replaces the earlier open challenge", async () => {
    const { email, token, secret } = await enrolledWithChallenge();
    await platformSignIn(db, { email, password: PASSWORD, ip: IP }, roomyLimiters());
    const clock = nextClock();
    await expect(verifyPlatformSecondStep(db, { token, code: totpCode(secret, clock()), ip: IP }, roomyLimiters(), clock)).rejects.toMatchObject({
      message: expect.stringMatching(/expired/),
    });
  });
});

describe("owner reset (CLI only)", () => {
  it("clears two-step, ends every session and challenge, deletes recovery codes, audits it, and forces re-enrolment", async () => {
    const { id, email, token } = await enrolledWithChallenge();
    const s = await signInWith2fa(db, email, PASSWORD, IP);
    expect(await resolvePlatformSession(db, s.token)).not.toBeNull();
    const lines: string[] = [];
    await resetAdminTwoStep(db, { PLATFORM_ADMIN_EMAIL: email.toUpperCase() }, (l) => lines.push(l));
    expect(lines.join("\n")).toMatch(/reset/);
    expect(await resolvePlatformSession(db, s.token)).toBeNull();
    expect(await getPendingSignInKind(db, token)).toBeNull();
    expect(await db.select().from(platformAdminRecoveryCodes).where(eq(platformAdminRecoveryCodes.adminId, id))).toHaveLength(0);
    const [row] = await db.select().from(platformAdmins).where(eq(platformAdmins.id, id));
    expect(row).toMatchObject({ totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null });
    expect((await audits(id)).some((a) => a.action === "platform.2fa.reset" && a.subject === "cli")).toBe(true);
    const c = await platformSignIn(db, { email, password: PASSWORD, ip: IP }, roomyLimiters());
    expect(c.next).toBe("enrol");
    // A new secret, not the old one.
    const view = await getEnrolmentView(db, c.token);
    expect(view?.state === "enrol" && view.secret).not.toBe(knownSecrets.get(email));
  });

  it("refuses an unknown email and a missing one, changing nothing", async () => {
    await expect(resetAdminTwoStep(db, { PLATFORM_ADMIN_EMAIL: "nobody@example.test" }, () => undefined)).rejects.toThrow(/Nothing was changed/);
    await expect(resetAdminTwoStep(db, {}, () => undefined)).rejects.toThrow(/PLATFORM_ADMIN_EMAIL/);
  });
});

describe("audit content", () => {
  it("never contains a secret, a code or a recovery code", async () => {
    const { email, token, secret, recoveryCodes } = await enrolledWithChallenge();
    const clock = nextClock();
    const code = totpCode(secret, clock());
    await verifyPlatformSecondStep(db, { token, code: "111111", ip: IP }, roomyLimiters(), clock).catch(() => undefined);
    await verifyPlatformSecondStep(db, { token, code, ip: IP }, roomyLimiters(), clock);
    const dump = JSON.stringify(await db.select().from(platformAuditLogs));
    expect(dump).not.toContain(secret);
    expect(dump).not.toContain(`"${code}"`);
    expect(dump).not.toContain("111111");
    for (const c of recoveryCodes) expect(dump).not.toContain(c);
    expect(dump).not.toContain(email);
    const actions = new Set((await db.select({ a: platformAuditLogs.action }).from(platformAuditLogs)).map((r) => r.a));
    for (const a of actions) expect(a).toMatch(/^platform\.[a-z0-9_.]+$/);
  });
});
