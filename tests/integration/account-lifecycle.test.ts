import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, authTokens, emailOutbox, memberships, sessions, teamInvitations, tenants, users } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { listWorkspaces, resolveSession, signIn, signUp, switchWorkspace } from "@/server/modules/accounts";
import {
  VERIFY_MAX_PER_DAY,
  checkTokenUsable,
  issueEmailVerification,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
} from "@/server/modules/account-recovery";
import { OUTBOX_DEFAULTS, backoffMs, drainEmailOutbox, enqueueEmail, latestDevMail } from "@/server/modules/email-outbox";
import {
  INVITE_TTL_MS,
  MAX_RESENDS,
  acceptInvitationAsNewUser,
  acceptInvitationAsSignedInUser,
  acceptInvitationWithPassword,
  changeMemberRole,
  createInvitation,
  describeInvitation,
  listTeam,
  removeMember,
  resendInvitation,
  revokeInvitation,
} from "@/server/modules/team";
import { FakeEmailProvider } from "@/server/email/provider";
import type { EmailProvider, EmailSendResult } from "@/server/email/types";
import { sha256 } from "@/server/security/crypto";
import type { TenantContext } from "@/server/tenancy/permissions";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

let n = 0;
const addr = (label: string) => `${label}${++n}-${Math.random().toString(36).slice(2, 8)}@example.test`;

async function verify(userId: string) {
  await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
}

/** Raw link token of the newest QUEUED message (variables are removed once a message is final). */
async function queuedToken(to: string, template: string): Promise<string> {
  const [row] = await db
    .select({ v: emailOutbox.variables })
    .from(emailOutbox)
    .where(and(eq(emailOutbox.toEmail, to), eq(emailOutbox.templateId, template)))
    .orderBy(desc(emailOutbox.createdAt))
    .limit(1);
  const url = Object.values(row?.v ?? {}).find((x) => /\/(invite|reset-password|verify-email)\//.test(x));
  if (!url) throw new Error("no link in queued message");
  return url.split("/").pop()!;
}

const scripted = (...results: EmailSendResult[]): EmailProvider & { calls: number } => {
  const p = {
    id: "test",
    calls: 0,
    async send(): Promise<EmailSendResult> {
      p.calls++;
      return results.shift() ?? { ok: true, providerMessageId: `t_${p.calls}` };
    },
  };
  return p;
};

async function ownerOf(label: string) {
  const o = await makeTenant(db, label);
  await verify(o.userId);
  return o;
}

/** Invites by email and accepts as a brand-new person; returns that person's context. */
async function addMember(owner: TenantContext, role: "admin" | "manager" | "staff" | "analyst" | "owner") {
  const email = addr(role);
  await createInvitation(db, owner, { email, role });
  const token = await queuedToken(email, "team_invite");
  const acc = await acceptInvitationAsNewUser(db, token, { name: `New ${role}`, password: "correct-horse-battery" });
  const info = await resolveSession(db, acc.token);
  return { ctx: info!.context as TenantContext, email, session: acc };
}

describe("email outbox", () => {
  it("validates template variables and refuses unknown templates, newlines and non-http links", async () => {
    const base = { idempotencyKey: "key-valid-0001", templateId: "password_changed" as const, to: addr("v"), variables: { recipientName: "Asha" } };
    await expect(enqueueEmail(db, { ...base, variables: { recipientName: "Asha\nBcc: x@y.z" } })).rejects.toMatchObject({ code: "validation" });
    await expect(enqueueEmail(db, { ...base, variables: { recipientName: "A", extra: "x" } as never })).rejects.toMatchObject({ code: "validation" });
    await expect(enqueueEmail(db, { ...base, templateId: "nope" } as never)).rejects.toMatchObject({ code: "validation" });
    await expect(enqueueEmail(db, { ...base, to: "not an address" })).rejects.toMatchObject({ code: "validation" });
    await expect(
      enqueueEmail(db, { idempotencyKey: "key-valid-0002", templateId: "email_verify", to: addr("v"), variables: { recipientName: "A", verifyUrl: "javascript:alert(1)" } }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(enqueueEmail(db, { ...base, idempotencyKey: "short" })).rejects.toMatchObject({ code: "validation" });
  });

  it("is idempotent: the same key queues one row", async () => {
    const input = { idempotencyKey: `idem-${Math.random()}`, templateId: "password_changed" as const, to: addr("i"), variables: { recipientName: "Asha" } };
    const a = await enqueueEmail(db, input);
    const b = await enqueueEmail(db, input);
    expect(a.deduped).toBe(false);
    expect(b).toEqual({ id: a.id, deduped: true });
    const rows = await db.select().from(emailOutbox).where(eq(emailOutbox.idempotencyKey, input.idempotencyKey));
    expect(rows).toHaveLength(1);
  });

  it("sends once with the fake provider, keeps a dev preview only for it, and removes secret variables afterwards", async () => {
    const to = addr("s");
    const { id } = await enqueueEmail(db, {
      idempotencyKey: `send-${Math.random()}`,
      templateId: "password_reset",
      to,
      variables: { recipientName: "Asha", resetUrl: "http://localhost:3000/reset-password/SECRETTOKEN123" },
    });
    const out: string[] = [];
    const spies = [vi.spyOn(process.stdout, "write"), vi.spyOn(process.stderr, "write"), vi.spyOn(console, "log"), vi.spyOn(console, "info"), vi.spyOn(console, "warn")].map((s) =>
      s.mockImplementation(((chunk: unknown) => {
        out.push(String(chunk));
        return true;
      }) as never),
    );
    const res = await drainEmailOutbox(db, { provider: new FakeEmailProvider(), limit: 100 });
    spies.forEach((s) => s.mockRestore());
    expect(res.sent).toBeGreaterThanOrEqual(1);
    const [row] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, id));
    expect(row!.status).toBe("sent");
    expect(row!.provider).toBe("fake");
    expect(row!.variables.resetUrl).toBe("[removed]");
    expect(row!.devPreview).toContain("SECRETTOKEN123"); // fake provider only: the developer inbox
    expect((await latestDevMail(db, to))!.status).toBe("sent");
    expect(out.join("")).not.toContain("SECRETTOKEN123");
    // second pass does not resend
    const again = await drainEmailOutbox(db, { provider: new FakeEmailProvider(), limit: 100 });
    expect(again.sent).toBe(0);
  });

  it("a real-looking provider never gets a dev preview stored", async () => {
    const to = addr("np");
    const { id } = await enqueueEmail(db, { idempotencyKey: `np-${Math.random()}`, templateId: "password_changed", to, variables: { recipientName: "A" } });
    const p = scripted({ ok: true, providerMessageId: "x1", devPreview: "LEAK" });
    await drainEmailOutbox(db, { provider: p, limit: 100 });
    const [row] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, id));
    expect(row!.status).toBe("sent");
    expect(row!.devPreview).toBeNull();
  });

  it("retries with growing backoff and stops at needs_attention after the attempt limit", async () => {
    const { id } = await enqueueEmail(db, { idempotencyKey: `retry-${Math.random()}`, templateId: "password_changed", to: addr("r"), variables: { recipientName: "A" } });
    const fail = (): EmailSendResult => ({ ok: false, kind: "retryable", error: "Mailbox full for bob@example.test" });
    const p = scripted(...Array.from({ length: 10 }, fail));
    let t = new Date();
    let last = t;
    for (let i = 1; i <= OUTBOX_DEFAULTS.maxAttempts; i++) {
      // Not due earlier than the backoff says.
      await drainEmailOutbox(db, { provider: p, now: t, limit: 100 });
      const [row] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, id));
      expect(row!.attempts).toBe(i);
      if (i < OUTBOX_DEFAULTS.maxAttempts) {
        expect(row!.status).toBe("queued");
        expect(row!.nextAttemptAt.getTime()).toBe(t.getTime() + backoffMs(i));
        // Asking again before it is due does nothing.
        const early = await drainEmailOutbox(db, { provider: p, now: new Date(t.getTime() + 1000), limit: 100 });
        expect(early.claimed).toBe(0);
        last = row!.nextAttemptAt;
        t = new Date(last.getTime() + 1);
      }
    }
    const [done] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, id));
    expect(done!.status).toBe("needs_attention");
    expect(done!.attempts).toBe(OUTBOX_DEFAULTS.maxAttempts);
    expect(done!.lastError).not.toContain("bob@example.test"); // provider text is reduced to a code, never kept
    expect(p.calls).toBe(OUTBOX_DEFAULTS.maxAttempts);
    const after = await drainEmailOutbox(db, { provider: p, now: new Date(t.getTime() + 24 * 3600_000), limit: 100 });
    expect(after.claimed).toBe(0);
  });

  it("permanent errors fail at once; no provider connected keeps the message queued without using attempts", async () => {
    const a = await enqueueEmail(db, { idempotencyKey: `perm-${Math.random()}`, templateId: "password_changed", to: addr("p"), variables: { recipientName: "A" } });
    await drainEmailOutbox(db, { provider: scripted({ ok: false, kind: "permanent", error: "bad_address" }), limit: 100 });
    const [pa] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, a.id));
    expect(pa).toMatchObject({ status: "failed", lastError: "bad_address", attempts: 1 });

    const b = await enqueueEmail(db, { idempotencyKey: `nc-${Math.random()}`, templateId: "password_changed", to: addr("nc"), variables: { recipientName: "A" } });
    const now = new Date();
    const r = await drainEmailOutbox(db, { provider: scripted({ ok: false, kind: "not_configured", error: "no_email_provider_connected" }), now, limit: 100 });
    expect(r.deferred).toBeGreaterThanOrEqual(1);
    const [pb] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, b.id));
    expect(pb).toMatchObject({ status: "queued", attempts: 0, lastError: "no_email_provider_connected" });
    expect(pb!.nextAttemptAt.getTime()).toBe(now.getTime() + OUTBOX_DEFAULTS.notConfiguredRetryMs);
  });

  it("messages whose link has expired are failed, not sent", async () => {
    const to = addr("e");
    const { id } = await enqueueEmail(db, { idempotencyKey: `exp-${Math.random()}`, templateId: "password_reset", to, variables: { recipientName: "A", resetUrl: "http://localhost:3000/reset-password/TOK" } });
    const seen: string[] = [];
    const p: EmailProvider = { id: "t", send: async (m) => (seen.push(m.to), { ok: true, providerMessageId: "x" }) };
    await drainEmailOutbox(db, { provider: p, now: new Date(Date.now() + 2 * 3600_000), limit: 100 });
    const [row] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, id));
    expect(row).toMatchObject({ status: "failed", lastError: "expired_before_send" });
    expect(row!.variables.resetUrl).toBe("[removed]");
    expect(seen).not.toContain(to);
  });

  it("a provider that throws or hangs is treated as a retryable failure", async () => {
    const a = await enqueueEmail(db, { idempotencyKey: `thr-${Math.random()}`, templateId: "password_changed", to: addr("t"), variables: { recipientName: "A" } });
    const throwing: EmailProvider = { id: "t", send: async () => { throw new Error("boom to a@b.c"); } };
    await drainEmailOutbox(db, { provider: throwing, limit: 100 });
    const [r1] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, a.id));
    expect(r1).toMatchObject({ status: "queued", lastError: "send_exception" });
    const b = await enqueueEmail(db, { idempotencyKey: `hang-${Math.random()}`, templateId: "password_changed", to: addr("h"), variables: { recipientName: "A" } });
    const hanging: EmailProvider = { id: "t", send: () => new Promise(() => {}) };
    await drainEmailOutbox(db, { provider: hanging, sendTimeoutMs: 30, limit: 100 });
    const [r2] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, b.id));
    expect(r2).toMatchObject({ status: "queued", lastError: "send_timeout" });
  });

  it("two workers draining at once never send the same message twice", async () => {
    const to = addr("c");
    await enqueueEmail(db, { idempotencyKey: `conc-${Math.random()}`, templateId: "password_changed", to, variables: { recipientName: "A" } });
    let sends = 0;
    const slow: EmailProvider = {
      id: "t",
      send: async () => {
        sends++;
        await new Promise((r) => setTimeout(r, 40));
        return { ok: true, providerMessageId: "c1" };
      },
    };
    await Promise.all([drainEmailOutbox(db, { provider: slow, limit: 100 }), drainEmailOutbox(db, { provider: slow, limit: 100 })]);
    const rows = await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, to));
    expect(rows[0]!.status).toBe("sent");
    expect(sends).toBe(1);
  });

  it("bounds a batch", async () => {
    for (let i = 0; i < 4; i++) await enqueueEmail(db, { idempotencyKey: `b-${Math.random()}-${i}`, templateId: "password_changed", to: addr("bb"), variables: { recipientName: "A" } });
    const r = await drainEmailOutbox(db, { provider: scripted(), limit: 2 });
    expect(r.claimed).toBeLessThanOrEqual(2);
  });
});

describe("email verification", () => {
  it("issues a hashed single-use token, verifies once, rejects reuse, tampering and expiry", async () => {
    const o = await makeTenant(db, "ver");
    expect((await resolveSession(db, o.token))!.user.emailVerified).toBe(false);
    const r = await issueEmailVerification(db, o.userId);
    expect(r).toEqual({ alreadyVerified: false, queued: true });
    const token = await queuedToken(o.email, "email_verify");
    const [stored] = await db.select().from(authTokens).where(eq(authTokens.userId, o.userId));
    expect(stored!.tokenHash).toBe(sha256(token));
    expect(JSON.stringify(stored)).not.toContain(token);

    await expect(verifyEmail(db, token + "x")).rejects.toMatchObject({ code: "validation" });
    await expect(verifyEmail(db, "z".repeat(300))).rejects.toMatchObject({ code: "validation" });
    expect(await checkTokenUsable(db, "email_verify", token)).toBe(true);
    expect(await checkTokenUsable(db, "password_reset", token)).toBe(false); // wrong purpose
    await verifyEmail(db, token);
    expect((await resolveSession(db, o.token))!.user.emailVerified).toBe(true);
    await expect(verifyEmail(db, token)).rejects.toMatchObject({ code: "validation" }); // single use
    expect(await issueEmailVerification(db, o.userId)).toEqual({ alreadyVerified: true, queued: false });
    const audits = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, o.tenantId), eq(auditLogs.action, "account.email_verified")));
    expect(audits).toHaveLength(1);
  });

  it("expires after 48 hours and a newer link supersedes older ones", async () => {
    const o = await makeTenant(db, "ver2");
    await issueEmailVerification(db, o.userId);
    const first = await queuedToken(o.email, "email_verify");
    await issueEmailVerification(db, o.userId);
    const second = await queuedToken(o.email, "email_verify");
    expect(second).not.toBe(first);
    await expect(verifyEmail(db, first)).rejects.toMatchObject({ code: "validation" });
    await expect(verifyEmail(db, second, new Date(Date.now() + 49 * 3600_000))).rejects.toMatchObject({ code: "validation" });
    await verifyEmail(db, second);
  });

  it("is bounded per day and a token cannot verify a different user", async () => {
    const a = await makeTenant(db, "ver3");
    const b = await makeTenant(db, "ver4");
    for (let i = 0; i < VERIFY_MAX_PER_DAY; i++) await issueEmailVerification(db, a.userId);
    await expect(issueEmailVerification(db, a.userId)).rejects.toMatchObject({ code: "rate_limited" });
    const token = await queuedToken(a.email, "email_verify");
    await verifyEmail(db, token);
    expect((await resolveSession(db, a.token))!.user.emailVerified).toBe(true);
    expect((await resolveSession(db, b.token))!.user.emailVerified).toBe(false);
  });

  it("does not count if the account address changed since the link was sent", async () => {
    const o = await makeTenant(db, "ver5");
    await issueEmailVerification(db, o.userId);
    const token = await queuedToken(o.email, "email_verify");
    await db.update(users).set({ email: addr("changed") }).where(eq(users.id, o.userId));
    await expect(verifyEmail(db, token)).rejects.toMatchObject({ code: "validation" });
  });
});

describe("password reset", () => {
  it("answers the same for known and unknown addresses and only known ones get a token and a message", async () => {
    const o = await makeTenant(db, "pr1");
    const unknown = addr("ghost");
    const known = await requestPasswordReset(db, o.email);
    const unk = await requestPasswordReset(db, unknown);
    expect(known).toBe(unk); // both undefined: nothing observable differs
    expect(await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, unknown))).toHaveLength(0);
    expect(await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, o.email))).not.toHaveLength(0);
    await expect(requestPasswordReset(db, "not-an-email")).rejects.toMatchObject({ code: "validation" });
  });

  it("resets once, signs out every session, accepts the new password only, and tells the owner by email", async () => {
    const o = await makeTenant(db, "pr2");
    const second = await signIn(db, { email: o.email, password: "correct-horse-battery" });
    expect((await db.select().from(sessions).where(eq(sessions.userId, o.userId))).length).toBe(2);
    await requestPasswordReset(db, o.email);
    const token = await queuedToken(o.email, "password_reset");
    const [stored] = await db.select().from(authTokens).where(and(eq(authTokens.userId, o.userId), eq(authTokens.purpose, "password_reset")));
    expect(stored!.tokenHash).toBe(sha256(token));

    // A weak password is rejected without using up the link.
    await expect(resetPassword(db, token, "short")).rejects.toMatchObject({ code: "validation" });
    expect(await checkTokenUsable(db, "password_reset", token)).toBe(true);
    await expect(resetPassword(db, token + "A", "another-long-password")).rejects.toMatchObject({ code: "validation" });

    await resetPassword(db, token, "another-long-password");
    expect(await db.select().from(sessions).where(eq(sessions.userId, o.userId))).toHaveLength(0);
    expect(await resolveSession(db, o.token)).toBeNull();
    expect(await resolveSession(db, second.token)).toBeNull();
    await expect(signIn(db, { email: o.email, password: "correct-horse-battery" })).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(signIn(db, { email: o.email, password: "another-long-password" })).resolves.toBeTruthy();
    await expect(resetPassword(db, token, "yet-another-password")).rejects.toMatchObject({ code: "validation" }); // single use
    expect(await db.select().from(emailOutbox).where(and(eq(emailOutbox.toEmail, o.email), eq(emailOutbox.templateId, "password_changed")))).toHaveLength(1);
    const audits = await db.select({ a: auditLogs.action }).from(auditLogs).where(eq(auditLogs.tenantId, o.tenantId));
    expect(audits.map((x) => x.a)).toEqual(expect.arrayContaining(["account.password_reset_requested", "account.password_reset_completed"]));
    // Receiving the link proves the mailbox.
    const [u] = await db.select().from(users).where(eq(users.id, o.userId));
    expect(u!.emailVerifiedAt).not.toBeNull();
  });

  it("expires after 1 hour, a newer request kills the older link, and requests are bounded per hour", async () => {
    const o = await makeTenant(db, "pr3");
    await requestPasswordReset(db, o.email);
    const first = await queuedToken(o.email, "password_reset");
    await requestPasswordReset(db, o.email);
    const second = await queuedToken(o.email, "password_reset");
    await expect(resetPassword(db, first, "another-long-password")).rejects.toMatchObject({ code: "validation" });
    await expect(resetPassword(db, second, "another-long-password", new Date(Date.now() + 61 * 60_000))).rejects.toMatchObject({ code: "validation" });
    // Third request still works; the fourth within the hour creates nothing new (same silent answer).
    await requestPasswordReset(db, o.email);
    await requestPasswordReset(db, o.email);
    const rows = await db.select().from(authTokens).where(and(eq(authTokens.userId, o.userId), eq(authTokens.purpose, "password_reset")));
    expect(rows).toHaveLength(3);
  });

  it("a link for one person cannot change another person's password", async () => {
    const a = await makeTenant(db, "pr4");
    const b = await makeTenant(db, "pr5");
    await requestPasswordReset(db, a.email);
    const token = await queuedToken(a.email, "password_reset");
    await resetPassword(db, token, "another-long-password");
    await expect(signIn(db, { email: b.email, password: "correct-horse-battery" })).resolves.toBeTruthy();
    expect(await resolveSession(db, b.token)).not.toBeNull();
  });
});

describe("team invitations", () => {
  it("needs a verified inviter email", async () => {
    const o = await makeTenant(db, "unv");
    await expect(createInvitation(db, o, { email: addr("x"), role: "staff" })).rejects.toMatchObject({ code: "forbidden", message: expect.stringMatching(/Verify your email/) });
    expect((await listTeam(db, o)).inviterVerified).toBe(false);
  });

  it("without any email service nobody can confirm an address, so inviting by shared link is allowed", async () => {
    const o = await makeTenant(db, "unv2");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_PROVIDER", "");
    vi.stubEnv("APP_URL", "https://app.example.test");
    try {
      expect((await listTeam(db, o)).inviterVerified).toBe(true);
      await expect(createInvitation(db, o, { email: addr("x"), role: "staff" })).resolves.toMatchObject({ role: "staff" });
      // Nothing waits in the queue to be mailed to a stranger once a service is connected.
      const [inv] = (await listTeam(db, o)).invitations;
      await resendInvitation(db, o, inv!.id);
      expect(await db.select().from(emailOutbox).where(and(eq(emailOutbox.tenantId, o.tenantId), eq(emailOutbox.templateId, "team_invite")))).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("a person in two workspaces can open either, and nobody can open a workspace they are not in", async () => {
    const owner = await ownerOf("ws1");
    const stranger = await ownerOf("ws2");
    const member = await ownerOf("ws3");
    await db.insert(memberships).values({ tenantId: owner.tenantId, userId: member.userId, role: "staff" });
    expect((await listWorkspaces(db, member.userId)).map((w) => w.id)).toEqual([member.tenantId, owner.tenantId]);
    const s = await signIn(db, { email: member.email, password: "correct-horse-battery" });
    const session = (await resolveSession(db, s.token))!;
    await switchWorkspace(db, session, owner.tenantId);
    expect((await resolveSession(db, s.token))!.context).toMatchObject({ tenantId: owner.tenantId, role: "staff" });
    for (const id of [stranger.tenantId, "", "not-a-uuid"]) await expect(switchWorkspace(db, session, id)).rejects.toMatchObject({ code: "not_found" });
    expect((await resolveSession(db, s.token))!.context!.tenantId).toBe(owner.tenantId);
    // Signing in again on a store page opens the workspace that store is in, never one the person is not in.
    const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
    const mine = await createNativeStore(db, owner, profile);
    const foreign = await createNativeStore(db, stranger, profile);
    const back = async (id: string) => (await resolveSession(db, (await signIn(db, { email: member.email, password: "correct-horse-battery" }, `/app/stores/${id}/orders?q=a`)).token))!.context!.tenantId;
    expect(await back(mine.id)).toBe(owner.tenantId);
    expect(await back(foreign.id)).toBe(member.tenantId);
  });

  it("invite -> accept creates the member in THAT workspace only, with the stored role", async () => {
    const owner = await ownerOf("inv1");
    const other = await ownerOf("inv1b");
    const email = addr("new");
    const inv = await createInvitation(db, owner, { email: ` ${email.toUpperCase()} `, role: "manager" });
    expect(inv.acceptUrl).toContain("/invite/");
    const token = inv.acceptUrl.split("/").pop()!;
    const [row] = await db.select().from(teamInvitations).where(eq(teamInvitations.id, inv.id));
    expect(row!.tokenHash).toBe(sha256(token));
    expect(row!.expiresAt.getTime() - Date.now()).toBeGreaterThan(INVITE_TTL_MS - 60_000);
    expect(await describeInvitation(db, token)).toMatchObject({ state: "ready", role: "manager", email, accountExists: false });
    expect(await describeInvitation(db, token + "x")).toEqual({ state: "invalid" });

    await expect(acceptInvitationAsNewUser(db, token, { name: "Ravi", password: "short" })).rejects.toMatchObject({ code: "validation" });
    const acc = await acceptInvitationAsNewUser(db, token, { name: "Ravi", password: "correct-horse-battery" });
    expect(acc.tenantId).toBe(owner.tenantId);
    const info = await resolveSession(db, acc.token);
    expect(info!.context).toMatchObject({ tenantId: owner.tenantId, role: "manager" });
    expect(info!.user.emailVerified).toBe(false); // the inviter saw the link too, so it proves nothing about the address
    const mem = await db.select().from(memberships).where(eq(memberships.userId, acc.userId));
    expect(mem).toHaveLength(1);
    expect(await db.select().from(memberships).where(eq(memberships.tenantId, other.tenantId))).toHaveLength(1);
    // A new person does not get a workspace of their own from an invitation.
    expect((await db.select().from(tenants)).filter((t) => t.id === acc.tenantId)).toHaveLength(1);
    // Single use.
    await expect(acceptInvitationAsNewUser(db, token, { name: "Ravi", password: "correct-horse-battery" })).rejects.toMatchObject({ code: "validation" });
    expect(await describeInvitation(db, token)).toEqual({ state: "invalid" });
    const actions = (await db.select({ a: auditLogs.action }).from(auditLogs).where(eq(auditLogs.tenantId, owner.tenantId))).map((x) => x.a);
    expect(actions).toEqual(expect.arrayContaining(["team.invited", "team.invite_accepted"]));
    // The message was queued with the tenant attached.
    const [mail] = await db.select().from(emailOutbox).where(and(eq(emailOutbox.toEmail, email), eq(emailOutbox.templateId, "team_invite")));
    expect(mail!.tenantId).toBe(owner.tenantId);
  });

  it("expires after 7 days (describe says expired, accept refuses)", async () => {
    const owner = await ownerOf("inv2");
    const inv = await createInvitation(db, owner, { email: addr("late"), role: "staff" });
    const token = inv.acceptUrl.split("/").pop()!;
    const later = new Date(Date.now() + INVITE_TTL_MS + 1000);
    expect(await describeInvitation(db, token, later)).toMatchObject({ state: "expired" });
    await expect(acceptInvitationAsNewUser(db, token, { name: "Late", password: "correct-horse-battery" }, later)).rejects.toMatchObject({ code: "validation" });
    expect((await listTeam(db, owner, later)).invitations[0]!.expired).toBe(true);
    // The owner can invite the same address again once the first one has expired.
    await expect(createInvitation(db, owner, { email: inv.email, role: "staff" }, later)).resolves.toBeTruthy();
  });

  it("resend replaces the link, revoke kills it, duplicates and existing members are refused", async () => {
    const owner = await ownerOf("inv3");
    const email = addr("rs");
    const inv = await createInvitation(db, owner, { email, role: "staff" });
    const oldToken = inv.acceptUrl.split("/").pop()!;
    await expect(createInvitation(db, owner, { email, role: "staff" })).rejects.toMatchObject({ code: "conflict" });
    const re = await resendInvitation(db, owner, inv.id);
    const newToken = re.acceptUrl.split("/").pop()!;
    expect(newToken).not.toBe(oldToken);
    expect(await describeInvitation(db, oldToken)).toEqual({ state: "invalid" });
    await expect(acceptInvitationAsNewUser(db, oldToken, { name: "X", password: "correct-horse-battery" })).rejects.toMatchObject({ code: "validation" });
    expect(await describeInvitation(db, newToken)).toMatchObject({ state: "ready" });
    // Each resend queues its own message (distinct idempotency keys).
    expect(await db.select().from(emailOutbox).where(and(eq(emailOutbox.toEmail, email), eq(emailOutbox.templateId, "team_invite")))).toHaveLength(2);
    await revokeInvitation(db, owner, inv.id);
    expect(await describeInvitation(db, newToken)).toEqual({ state: "invalid" });
    await expect(resendInvitation(db, owner, inv.id)).rejects.toMatchObject({ code: "conflict" });
    await expect(revokeInvitation(db, owner, inv.id)).rejects.toMatchObject({ code: "conflict" });
    // Existing member
    await expect(createInvitation(db, owner, { email: owner.email, role: "staff" })).rejects.toMatchObject({ code: "conflict" });
  });

  it("bounds resends", async () => {
    const owner = await ownerOf("inv4");
    const inv = await createInvitation(db, owner, { email: addr("many"), role: "staff" });
    for (let i = 0; i < MAX_RESENDS; i++) await resendInvitation(db, owner, inv.id);
    await expect(resendInvitation(db, owner, inv.id)).rejects.toMatchObject({ code: "limit_reached" });
  });

  it("an existing person must prove their password; a signed-in stranger cannot use the link; a failed try keeps the link usable", async () => {
    const owner = await ownerOf("inv5");
    const home = await makeTenant(db, "home"); // existing user with their own workspace
    const inv = await createInvitation(db, owner, { email: home.email, role: "analyst" });
    const token = inv.acceptUrl.split("/").pop()!;
    expect(await describeInvitation(db, token)).toMatchObject({ state: "ready", accountExists: true });
    await expect(acceptInvitationAsNewUser(db, token, { name: "Evil", password: "correct-horse-battery" })).rejects.toMatchObject({ code: "conflict" });
    await expect(acceptInvitationWithPassword(db, token, "wrong-password-here")).rejects.toMatchObject({ code: "unauthenticated" });
    // A different signed-in user cannot take the invitation.
    const stranger = await makeTenant(db, "stranger");
    await expect(acceptInvitationAsSignedInUser(db, token, stranger.userId)).rejects.toMatchObject({ code: "forbidden" });
    expect(await describeInvitation(db, token)).toMatchObject({ state: "ready" });

    const acc = await acceptInvitationWithPassword(db, token, "correct-horse-battery");
    expect(acc.tenantId).toBe(owner.tenantId);
    const info = await resolveSession(db, acc.token);
    expect(info!.context).toMatchObject({ tenantId: owner.tenantId, role: "analyst" });
    // Their own workspace is untouched.
    const mem = await db.select().from(memberships).where(eq(memberships.userId, home.userId));
    expect(mem.map((m) => `${m.tenantId === home.tenantId}:${m.role}`).sort()).toEqual(["false:analyst", "true:owner"]);
  });

  it("a removed member can be invited again and gets the new role back", async () => {
    const owner = await ownerOf("inv6");
    const m = await addMember(owner, "staff");
    await removeMember(db, owner, m.ctx.userId);
    expect(await resolveSession(db, m.session.token)).toMatchObject({ context: null });
    const inv = await createInvitation(db, owner, { email: m.email, role: "manager" });
    const acc = await acceptInvitationWithPassword(db, inv.acceptUrl.split("/").pop()!, "correct-horse-battery");
    expect((await resolveSession(db, acc.token))!.context).toMatchObject({ role: "manager", tenantId: owner.tenantId });
  });
});

describe("role rules", () => {
  it("only owners grant admin or owner; nobody grants above their own role", async () => {
    const owner = await ownerOf("rr1");
    const admin = (await addMember(owner, "admin")).ctx;
    await verify(admin.userId);
    await expect(createInvitation(db, admin, { email: addr("a"), role: "admin" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(createInvitation(db, admin, { email: addr("a"), role: "owner" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(createInvitation(db, admin, { email: addr("a"), role: "manager" })).resolves.toBeTruthy();
    // owner may
    await expect(createInvitation(db, owner, { email: addr("a"), role: "admin" })).resolves.toBeTruthy();
    await expect(createInvitation(db, owner, { email: addr("a"), role: "owner" })).resolves.toBeTruthy();
    await expect(createInvitation(db, owner, { email: addr("a"), role: "superuser" })).rejects.toMatchObject({ code: "validation" });
    for (const role of ["manager", "staff", "analyst"] as const) {
      const lower = (await addMember(owner, role)).ctx;
      await verify(lower.userId);
      await expect(createInvitation(db, lower, { email: addr("l"), role: "analyst" })).rejects.toMatchObject({ code: "forbidden" });
      await expect(listTeam(db, lower)).rejects.toMatchObject({ code: "forbidden" });
      await expect(removeMember(db, lower, owner.userId)).rejects.toMatchObject({ code: "forbidden" });
      await expect(changeMemberRole(db, lower, lower.userId, "owner")).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("an admin cannot promote, demote or remove people at or above admin, nor change their own role", async () => {
    const owner = await ownerOf("rr2");
    const admin = (await addMember(owner, "admin")).ctx;
    const admin2 = (await addMember(owner, "admin")).ctx;
    const mgr = (await addMember(owner, "manager")).ctx;
    await expect(changeMemberRole(db, admin, mgr.userId, "admin")).rejects.toMatchObject({ code: "forbidden" });
    await expect(changeMemberRole(db, admin, mgr.userId, "owner")).rejects.toMatchObject({ code: "forbidden" });
    await expect(changeMemberRole(db, admin, admin2.userId, "staff")).rejects.toMatchObject({ code: "forbidden" });
    await expect(changeMemberRole(db, admin, owner.userId, "staff")).rejects.toMatchObject({ code: "forbidden" });
    await expect(changeMemberRole(db, admin, admin.userId, "owner")).rejects.toMatchObject({ code: "forbidden" });
    await expect(removeMember(db, admin, owner.userId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(removeMember(db, admin, admin2.userId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(removeMember(db, admin, admin.userId)).rejects.toMatchObject({ code: "forbidden" });
    // what an admin may do
    await expect(changeMemberRole(db, admin, mgr.userId, "analyst")).resolves.toEqual({ role: "analyst" });
    await removeMember(db, admin, mgr.userId);
    // The resolved session of a demoted person uses the new role on the next request.
    const staff = await addMember(owner, "staff");
    await changeMemberRole(db, owner, staff.ctx.userId, "analyst");
    expect((await resolveSession(db, staff.session.token))!.context!.role).toBe("analyst");
  });

  it("the last owner can be neither demoted nor removed, even by racing owners", async () => {
    const owner = await ownerOf("rr3");
    await expect(changeMemberRole(db, owner, owner.userId, "admin")).rejects.toMatchObject({ code: "conflict" });
    await expect(removeMember(db, owner, owner.userId)).rejects.toMatchObject({ code: "forbidden" });
    const second = (await addMember(owner, "owner")).ctx;
    // Two owners demote each other at the same moment: exactly one succeeds.
    const results = await Promise.allSettled([changeMemberRole(db, owner, second.userId, "staff"), changeMemberRole(db, second, owner.userId, "staff")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const owners = await db.select().from(memberships).where(and(eq(memberships.tenantId, owner.tenantId), eq(memberships.role, "owner"), eq(memberships.status, "active")));
    expect(owners).toHaveLength(1);
  });

  it("removing a member ends their access at once and is audited", async () => {
    const owner = await ownerOf("rr4");
    const m = await addMember(owner, "staff");
    expect((await resolveSession(db, m.session.token))!.context).not.toBeNull();
    await removeMember(db, owner, m.ctx.userId);
    expect((await resolveSession(db, m.session.token))!.context).toBeNull();
    const team = await listTeam(db, owner);
    expect(team.members.map((x) => x.userId)).not.toContain(m.ctx.userId);
    const actions = (await db.select({ a: auditLogs.action }).from(auditLogs).where(eq(auditLogs.tenantId, owner.tenantId))).map((x) => x.a);
    expect(actions).toContain("team.member_removed");
    await expect(removeMember(db, owner, m.ctx.userId)).rejects.toMatchObject({ code: "not_found" });
    await expect(removeMember(db, owner, "not-a-uuid")).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("tenant isolation (team, outbox, tokens)", () => {
  it("another workspace's invitations and members read as not found; lists never mix", async () => {
    const a = await ownerOf("iso1");
    const b = await ownerOf("iso2");
    const inv = await createInvitation(db, a, { email: addr("iso"), role: "staff" });
    const member = await addMember(a, "staff");
    await expect(revokeInvitation(db, b, inv.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(resendInvitation(db, b, inv.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(changeMemberRole(db, b, member.ctx.userId, "admin")).rejects.toMatchObject({ code: "not_found" });
    await expect(removeMember(db, b, member.ctx.userId)).rejects.toMatchObject({ code: "not_found" });
    const tb = await listTeam(db, b);
    expect(tb.invitations).toHaveLength(0);
    expect(tb.members.map((m) => m.userId)).toEqual([b.userId]);
    const ta = await listTeam(db, a);
    expect(ta.invitations).toHaveLength(1);
    // Nothing was changed by the failed attempts.
    expect((await resolveSession(db, member.session.token))!.context).toMatchObject({ tenantId: a.tenantId, role: "staff" });
    // Invitation delivery status comes from this tenant's own outbox row.
    expect(ta.invitations[0]!.emailStatus).toBe("queued");
    const rowsB = await db.select().from(emailOutbox).where(eq(emailOutbox.tenantId, b.tenantId));
    expect(rowsB.every((r) => r.toEmail !== inv.email)).toBe(true);
  });

  it("an invitation token for workspace A never creates a membership in workspace B", async () => {
    const a = await ownerOf("iso3");
    const b = await ownerOf("iso4");
    const email = addr("only-a");
    const inv = await createInvitation(db, a, { email, role: "manager" });
    const acc = await acceptInvitationAsNewUser(db, inv.acceptUrl.split("/").pop()!, { name: "Zed", password: "correct-horse-battery" });
    expect(await db.select().from(memberships).where(and(eq(memberships.tenantId, b.tenantId), eq(memberships.userId, acc.userId)))).toHaveLength(0);
  });

  it("user-level tokens belong to one person: signing up two people keeps their tokens apart", async () => {
    const a = await signUp(db, { name: "A", email: addr("ta"), password: "correct-horse-battery", organizationName: "OA" });
    const b = await signUp(db, { name: "B", email: addr("tb"), password: "correct-horse-battery", organizationName: "OB" });
    await issueEmailVerification(db, a.userId);
    expect(await db.select().from(authTokens).where(eq(authTokens.userId, b.userId))).toHaveLength(0);
  });
});

describe("worker tick", () => {
  it("drains the outbox as one bounded step and reports it", async () => {
    const { runWorkerTick } = await import("@/server/worker/tick");
    const to = addr("tick");
    await enqueueEmail(db, { idempotencyKey: `tick-${Math.random()}`, templateId: "password_changed", to, variables: { recipientName: "A" } });
    const sent: string[] = [];
    const provider: EmailProvider = { id: "t", send: async (m) => (sent.push(m.to), { ok: true, providerMessageId: "w1" }) };
    const r = await runWorkerTick(db, { emailProvider: provider, emailDrainLimit: 100, maxRuns: 1 });
    expect(r.emailOutbox?.sent).toBeGreaterThanOrEqual(1);
    expect(sent).toContain(to);
    const off = await runWorkerTick(db, { emailProvider: provider, emailDrainLimit: 0, maxRuns: 1 });
    expect(off.emailOutbox).toBeNull();
  });
});
