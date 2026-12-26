/**
 * Team: invitations, role changes and removal for one workspace.
 *
 * Rules (also documented in docs/DECISIONS.md, ADR-ACC-1..):
 *  - Who may grant what: owner any role; admin only manager, staff, analyst. Nobody grants above their own role,
 *    and an admin can neither change nor remove an owner or another admin.
 *  - Invitations: unguessable single-use token (only its sha256 is stored), 7-day expiry, one open invitation per address,
 *    resend replaces the token (the old link dies), revoke kills it. The role comes from the stored row, never from the link.
 *  - Accepting links a person to THAT workspace only. A new person gets an account whose address is NOT
 *    confirmed (the inviter also sees the link, so holding it proves nothing); an existing person must prove the password. The claim of the token and the membership are one transaction.
 *  - The last active owner can never be demoted or removed (rows are locked while counting, so two owners cannot both leave).
 *  - Inviting needs a verified email on the inviter's account (we send mail in our name: an unverified sign-up must not
 *    be able to use us to mail strangers). When this server cannot send email at all, nobody could ever confirm an address
 *    and no mail leaves in our name, so the rule is off: the link is shared by hand (ADR-ACC-3).
 *  - Every service function takes a server-resolved TenantContext; another workspace's ids read as not_found.
 */
import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { emailOutbox, memberships, sessions, teamInvitations, tenants, users, type EmailStatus, type InvitationStatus, type Role } from "@/server/db/schema";
import { appBaseUrl } from "@/server/email/links";
import { emailDeliveryState } from "@/server/email/provider";
import { oneLine } from "@/server/email/templates";
import { hashPassword, randomToken, sha256, verifyPassword } from "@/server/security/crypto";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { createSession, type CreatedSession } from "./accounts";
import { recordAudit } from "./audit";
import { enqueueEmail } from "./email-outbox";
import { DomainError } from "./errors";
import { visibleText, zodFieldErrors } from "./validation";

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_RESENDS = 5;
/** Active members + open invitations per workspace. No plan limit is exposed by the usage module yet (D-07). */
export const MAX_TEAM_SIZE = 50;
export const ROLES: readonly Role[] = ["owner", "admin", "manager", "staff", "analyst"];
export const ROLE_LABELS: Record<Role, string> = { owner: "Owner", admin: "Admin", manager: "Manager", staff: "Staff", analyst: "Analyst" };

/** Roles a person holding `role` may invite, assign, change or remove. */
export function assignableRoles(role: Role): Role[] {
  if (role === "owner") return [...ROLES];
  if (role === "admin") return ["manager", "staff", "analyst"];
  return [];
}

const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);
const roleSchema = z.enum(["owner", "admin", "manager", "staff", "analyst"], { error: "Choose a role." });
const inviteSchema = z.object({ email: emailSchema, role: roleSchema });

const INVALID_INVITE = "This invitation is no longer valid. Ask the workspace owner to send a new one.";

function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e, depth = 0; cur && depth < 4; depth++) {
    if ((cur as { code?: unknown }).code === "23505") return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function asDb(tx: Tx): Db {
  return tx as unknown as Db;
}

/* ------------------------------------------------------------------ reading */

export interface TeamMember {
  userId: string;
  name: string;
  email: string;
  role: Role;
  joinedAt: Date;
  isYou: boolean;
}

export interface TeamInvitation {
  id: string;
  email: string;
  role: Role;
  expiresAt: Date;
  expired: boolean;
  resendCount: number;
  invitedByName: string | null;
  createdAt: Date;
  emailStatus: EmailStatus | null;
  emailProvider: string | null;
}

export interface TeamOverview {
  members: TeamMember[];
  invitations: TeamInvitation[];
  /** Roles the caller may invite / assign. */
  assignable: Role[];
  inviterVerified: boolean;
}

export async function listTeam(db: Db, ctx: TenantContext, now = new Date()): Promise<TeamOverview> {
  authorize(ctx, "team.read");
  const memberRows = await db
    .select({ userId: users.id, name: users.name, email: users.email, role: memberships.role, joinedAt: memberships.createdAt })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.status, "active")))
    .orderBy(asc(memberships.createdAt))
    .limit(200);
  const rank = new Map(ROLES.map((r, i) => [r, i] as const));
  const members = memberRows
    .map((m) => ({ ...m, isYou: m.userId === ctx.userId }))
    .sort((a, b) => (rank.get(a.role)! - rank.get(b.role)!) || a.joinedAt.getTime() - b.joinedAt.getTime());

  const inviteRows = await db
    .select({
      id: teamInvitations.id,
      email: teamInvitations.email,
      role: teamInvitations.role,
      expiresAt: teamInvitations.expiresAt,
      resendCount: teamInvitations.resendCount,
      createdAt: teamInvitations.createdAt,
      invitedByName: users.name,
      emailStatus: emailOutbox.status,
      emailProvider: emailOutbox.provider,
    })
    .from(teamInvitations)
    .leftJoin(users, eq(users.id, teamInvitations.invitedByUserId))
    .leftJoin(emailOutbox, eq(emailOutbox.id, teamInvitations.emailOutboxId))
    .where(and(eq(teamInvitations.tenantId, ctx.tenantId), eq(teamInvitations.status, "pending")))
    .orderBy(desc(teamInvitations.createdAt))
    .limit(100);

  const [me] = await db.select({ v: users.emailVerifiedAt }).from(users).where(eq(users.id, ctx.userId)).limit(1);
  return {
    members,
    invitations: inviteRows.map((i) => ({ ...i, expired: i.expiresAt.getTime() <= now.getTime() })),
    assignable: assignableRoles(ctx.role),
    inviterVerified: Boolean(me?.v) || !confirmationPossible(),
  };
}

/* --------------------------------------------------------------- invitations */

const confirmationPossible = () => emailDeliveryState() !== "not_configured";

async function requireVerifiedInviter(db: Pick<Db, "select">, userId: string): Promise<{ name: string }> {
  const [u] = await db.select({ name: users.name, v: users.emailVerifiedAt }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u) throw new DomainError("not_found", "Account not found.");
  if (!u.v && confirmationPossible()) throw new DomainError("forbidden", "Verify your email address before inviting teammates. We sent you a link when you signed up; you can ask for a new one from the banner at the top.");
  return { name: u.name };
}

/** Without an email service the link is shared by hand. Queuing it would mail strangers later, once a service is connected. */
const inviteMail = (tx: Tx, input: Parameters<typeof enqueueEmail>[1], now: Date) => (confirmationPossible() ? enqueueEmail(tx, input, now) : Promise.resolve(null));

function acceptUrl(token: string): string {
  return `${appBaseUrl()}/invite/${token}`;
}

function expiryText(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export interface InvitationCreated {
  id: string;
  email: string;
  role: Role;
  expiresAt: Date;
  /** The raw link. Returned once so an owner can share it by hand when email is not connected; never stored. */
  acceptUrl: string;
}

export async function createInvitation(db: Db, ctx: TenantContext, input: { email: string; role: string }, now = new Date()): Promise<InvitationCreated> {
  authorize(ctx, "team.manage");
  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  const { email, role } = parsed.data;
  if (!assignableRoles(ctx.role).includes(role)) {
    throw new DomainError("forbidden", "You cannot invite someone to a role higher than your own.", { role: "Choose a role you are allowed to grant." });
  }
  const inviter = await requireVerifiedInviter(db, ctx.userId);
  const token = randomToken(32);
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);

  try {
    return await db.transaction(async (tx) => {
      const [tenant] = await tx.select({ name: tenants.name, status: tenants.status }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
      if (!tenant || tenant.status !== "active") throw new DomainError("not_found", "Workspace not found.");

      const [activeRow] = await tx
        .select({ active: sql<number>`count(*)::int` })
        .from(memberships)
        .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.status, "active")));
      const [openRow] = await tx
        .select({ open: sql<number>`count(*)::int` })
        .from(teamInvitations)
        .where(and(eq(teamInvitations.tenantId, ctx.tenantId), eq(teamInvitations.status, "pending"), gt(teamInvitations.expiresAt, now)));
      if ((activeRow?.active ?? 0) + (openRow?.open ?? 0) >= MAX_TEAM_SIZE) {
        throw new DomainError("limit_reached", `A workspace can have up to ${MAX_TEAM_SIZE} members and open invitations. Remove one first.`);
      }

      const [already] = await tx
        .select({ id: users.id })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.status, "active"), eq(users.email, email)))
        .limit(1);
      if (already) throw new DomainError("conflict", "This person is already on your team.", { email: "Already a member." });

      const [open1] = await tx
        .select({ id: teamInvitations.id, expiresAt: teamInvitations.expiresAt })
        .from(teamInvitations)
        .where(and(eq(teamInvitations.tenantId, ctx.tenantId), eq(teamInvitations.email, email), eq(teamInvitations.status, "pending")))
        .limit(1);
      if (open1) {
        if (open1.expiresAt.getTime() > now.getTime()) {
          throw new DomainError("conflict", "This address already has an open invitation. Use Resend in the pending list.", { email: "Already invited." });
        }
        // An expired invitation is closed so a fresh one can be sent.
        await tx.update(teamInvitations).set({ status: "revoked", revokedAt: now }).where(eq(teamInvitations.id, open1.id));
      }

      const [inv] = await tx
        .insert(teamInvitations)
        .values({ tenantId: ctx.tenantId, email, role, tokenHash: sha256(token), invitedByUserId: ctx.userId, expiresAt })
        .returning({ id: teamInvitations.id });
      const mail = await inviteMail(tx, {
        idempotencyKey: `team_invite:${inv!.id}:0`,
        templateId: "team_invite",
        to: email,
        tenantId: ctx.tenantId,
        variables: {
          inviterName: oneLine(inviter.name),
          organizationName: oneLine(tenant.name),
          roleLabel: ROLE_LABELS[role],
          acceptUrl: acceptUrl(token),
          expiresOn: expiryText(expiresAt),
        },
      }, now);
      await tx.update(teamInvitations).set({ emailOutboxId: mail?.id ?? null }).where(eq(teamInvitations.id, inv!.id));
      await recordAudit(asDb(tx), {
        tenantId: ctx.tenantId,
        actorType: "user",
        actorId: ctx.userId,
        action: "team.invited",
        targetType: "invitation",
        targetId: inv!.id,
        summary: { role, emailDomain: email.split("@")[1] },
      });
      return { id: inv!.id, email, role, expiresAt, acceptUrl: acceptUrl(token) };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "This address already has an open invitation. Use Resend in the pending list.", { email: "Already invited." });
    throw e;
  }
}

async function loadOwnInvitation(db: Pick<Db, "select">, ctx: TenantContext, id: string) {
  if (!z.uuid().safeParse(id).success) throw new DomainError("not_found", "Invitation not found.");
  const [inv] = await db
    .select()
    .from(teamInvitations)
    .where(and(eq(teamInvitations.id, id), eq(teamInvitations.tenantId, ctx.tenantId)))
    .limit(1);
  if (!inv) throw new DomainError("not_found", "Invitation not found.");
  return inv;
}

export async function resendInvitation(db: Db, ctx: TenantContext, invitationId: string, now = new Date()): Promise<InvitationCreated> {
  authorize(ctx, "team.manage");
  const inv = await loadOwnInvitation(db, ctx, invitationId);
  if (inv.status !== "pending") throw new DomainError("conflict", "This invitation is no longer pending.");
  if (!assignableRoles(ctx.role).includes(inv.role)) throw new DomainError("forbidden", "You cannot manage an invitation for a role higher than your own.");
  const inviter = await requireVerifiedInviter(db, ctx.userId);
  if (inv.resendCount >= MAX_RESENDS) {
    throw new DomainError("limit_reached", "This invitation was resent too many times. Revoke it and invite again.");
  }
  const token = randomToken(32);
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const count = inv.resendCount + 1;
  return db.transaction(async (tx) => {
    const [tenant] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    // Conditional on the still-pending state and the count we read: concurrent resends cannot both pass.
    const updated = await tx
      .update(teamInvitations)
      .set({ tokenHash: sha256(token), expiresAt, resendCount: count })
      .where(and(eq(teamInvitations.id, inv.id), eq(teamInvitations.tenantId, ctx.tenantId), eq(teamInvitations.status, "pending"), eq(teamInvitations.resendCount, inv.resendCount)))
      .returning({ id: teamInvitations.id });
    if (updated.length === 0) throw new DomainError("conflict", "This invitation changed. Refresh and try again.");
    const mail = await inviteMail(tx, {
      idempotencyKey: `team_invite:${inv.id}:${count}`,
      templateId: "team_invite",
      to: inv.email,
      tenantId: ctx.tenantId,
      variables: {
        inviterName: oneLine(inviter.name),
        organizationName: oneLine(tenant?.name ?? "your workspace"),
        roleLabel: ROLE_LABELS[inv.role],
        acceptUrl: acceptUrl(token),
        expiresOn: expiryText(expiresAt),
      },
    }, now);
    await tx.update(teamInvitations).set({ emailOutboxId: mail?.id ?? null }).where(eq(teamInvitations.id, inv.id));
    await recordAudit(asDb(tx), { tenantId: ctx.tenantId, actorType: "user", actorId: ctx.userId, action: "team.invite_resent", targetType: "invitation", targetId: inv.id, summary: { role: inv.role } });
    return { id: inv.id, email: inv.email, role: inv.role, expiresAt, acceptUrl: acceptUrl(token) };
  });
}

export async function revokeInvitation(db: Db, ctx: TenantContext, invitationId: string, now = new Date()): Promise<void> {
  authorize(ctx, "team.manage");
  const inv = await loadOwnInvitation(db, ctx, invitationId);
  if (inv.status !== "pending") throw new DomainError("conflict", "This invitation is no longer pending.");
  if (!assignableRoles(ctx.role).includes(inv.role)) throw new DomainError("forbidden", "You cannot manage an invitation for a role higher than your own.");
  await db.transaction(async (tx) => {
    const done = await tx
      .update(teamInvitations)
      .set({ status: "revoked", revokedAt: now })
      .where(and(eq(teamInvitations.id, inv.id), eq(teamInvitations.tenantId, ctx.tenantId), eq(teamInvitations.status, "pending")))
      .returning({ id: teamInvitations.id });
    if (done.length === 0) throw new DomainError("conflict", "This invitation is no longer pending.");
    await recordAudit(asDb(tx), { tenantId: ctx.tenantId, actorType: "user", actorId: ctx.userId, action: "team.invite_revoked", targetType: "invitation", targetId: inv.id, summary: { role: inv.role } });
  });
}

/* ------------------------------------------------------------ members */

/** Locks the workspace's active owner rows so concurrent demotions/removals are serialized. */
async function lockActiveOwners(tx: Tx, tenantId: string): Promise<string[]> {
  const rows = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.role, "owner"), eq(memberships.status, "active")))
    .for("update");
  return rows.map((r) => r.userId);
}

async function loadActiveMember(tx: Tx, ctx: TenantContext, userId: string) {
  if (!z.uuid().safeParse(userId).success) throw new DomainError("not_found", "Team member not found.");
  const [m] = await tx
    .select({ userId: memberships.userId, role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, userId), eq(memberships.status, "active")))
    .for("update")
    .limit(1);
  if (!m) throw new DomainError("not_found", "Team member not found.");
  return m;
}

const LAST_OWNER = "Every workspace needs at least one owner. Make someone else an owner first.";

export async function changeMemberRole(db: Db, ctx: TenantContext, targetUserId: string, newRoleInput: string): Promise<{ role: Role }> {
  authorize(ctx, "team.manage");
  const parsedRole = roleSchema.safeParse(newRoleInput);
  if (!parsedRole.success) throw new DomainError("validation", "Choose a role.", { role: "Choose a role." });
  const newRole = parsedRole.data;
  return db.transaction(async (tx) => {
    const owners = await lockActiveOwners(tx, ctx.tenantId);
    const target = await loadActiveMember(tx, ctx, targetUserId);
    const allowed = assignableRoles(ctx.role);
    if (!allowed.includes(target.role) || !allowed.includes(newRole)) {
      throw new DomainError("forbidden", "You cannot change roles at or above your own level. Ask an owner.");
    }
    if (target.userId === ctx.userId && ctx.role !== "owner") {
      throw new DomainError("forbidden", "You cannot change your own role.");
    }
    if (target.role === newRole) return { role: newRole };
    if (target.role === "owner" && newRole !== "owner" && owners.filter((id) => id !== target.userId).length === 0) {
      throw new DomainError("conflict", LAST_OWNER);
    }
    await tx
      .update(memberships)
      .set({ role: newRole })
      .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, target.userId)));
    await recordAudit(asDb(tx), {
      tenantId: ctx.tenantId,
      actorType: "user",
      actorId: ctx.userId,
      action: "team.role_changed",
      targetType: "user",
      targetId: target.userId,
      summary: { from: target.role, to: newRole },
    });
    return { role: newRole };
  });
}

export async function removeMember(db: Db, ctx: TenantContext, targetUserId: string): Promise<void> {
  authorize(ctx, "team.manage");
  await db.transaction(async (tx) => {
    const owners = await lockActiveOwners(tx, ctx.tenantId);
    const target = await loadActiveMember(tx, ctx, targetUserId);
    if (target.userId === ctx.userId) throw new DomainError("forbidden", "You cannot remove yourself. Ask another owner or admin.");
    if (!assignableRoles(ctx.role).includes(target.role)) throw new DomainError("forbidden", "You cannot remove someone at or above your own level. Ask an owner.");
    if (target.role === "owner" && owners.filter((id) => id !== target.userId).length === 0) throw new DomainError("conflict", LAST_OWNER);
    await tx
      .update(memberships)
      .set({ status: "revoked" })
      .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, target.userId)));
    // Their open sessions stop resolving to this workspace on the very next request (membership is re-checked);
    // also clear the pointer so they are not left on a dead workspace.
    await tx
      .update(sessions)
      .set({ activeTenantId: null, activeStoreId: null })
      .where(and(eq(sessions.userId, target.userId), eq(sessions.activeTenantId, ctx.tenantId)));
    await recordAudit(asDb(tx), { tenantId: ctx.tenantId, actorType: "user", actorId: ctx.userId, action: "team.member_removed", targetType: "user", targetId: target.userId, summary: { role: target.role } });
  });
}

/* ------------------------------------------------------- accepting (public) */

export type InvitationView =
  | { state: "invalid" }
  | { state: "expired"; organizationName: string }
  | { state: "ready"; organizationName: string; role: Role; roleLabel: string; email: string; accountExists: boolean };

/** Read-only look at a link for the accept page. Reveals nothing for a token that does not exist. */
export async function describeInvitation(db: Db, token: string, now = new Date()): Promise<InvitationView> {
  if (!token || token.length > 200) return { state: "invalid" };
  const [row] = await db
    .select({ id: teamInvitations.id, email: teamInvitations.email, role: teamInvitations.role, status: teamInvitations.status, expiresAt: teamInvitations.expiresAt, org: tenants.name, tenantStatus: tenants.status })
    .from(teamInvitations)
    .innerJoin(tenants, eq(tenants.id, teamInvitations.tenantId))
    .where(eq(teamInvitations.tokenHash, sha256(token)))
    .limit(1);
  if (!row || row.status !== "pending" || row.tenantStatus !== "active") return { state: "invalid" };
  if (row.expiresAt.getTime() <= now.getTime()) return { state: "expired", organizationName: row.org };
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, row.email)).limit(1);
  return { state: "ready", organizationName: row.org, role: row.role, roleLabel: ROLE_LABELS[row.role], email: row.email, accountExists: Boolean(u) };
}

export interface AcceptedInvitation extends CreatedSession {
  tenantId: string;
}

/** Claims the token (single use) and returns the invitation. Must run inside the transaction that creates the membership. */
async function claimInvitation(tx: Tx, token: string, now: Date) {
  if (!token || token.length > 200) throw new DomainError("validation", INVALID_INVITE);
  const [claimed] = await tx
    .update(teamInvitations)
    .set({ status: "accepted", acceptedAt: now })
    .where(and(eq(teamInvitations.tokenHash, sha256(token)), eq(teamInvitations.status, "pending"), gt(teamInvitations.expiresAt, now)))
    .returning({ id: teamInvitations.id, tenantId: teamInvitations.tenantId, email: teamInvitations.email, role: teamInvitations.role });
  if (!claimed) throw new DomainError("validation", INVALID_INVITE);
  const [tenant] = await tx.select({ status: tenants.status }).from(tenants).where(eq(tenants.id, claimed.tenantId)).limit(1);
  if (!tenant || tenant.status !== "active") throw new DomainError("validation", INVALID_INVITE);
  return claimed;
}

async function joinTenant(tx: Tx, inv: { id: string; tenantId: string; role: Role }, userId: string, now: Date) {
  const [existing] = await tx
    .select({ status: memberships.status })
    .from(memberships)
    .where(and(eq(memberships.tenantId, inv.tenantId), eq(memberships.userId, userId)))
    .for("update")
    .limit(1);
  if (existing?.status === "active") throw new DomainError("conflict", "You are already a member of this workspace. Sign in instead.");
  if (existing) {
    await tx.update(memberships).set({ role: inv.role, status: "active" }).where(and(eq(memberships.tenantId, inv.tenantId), eq(memberships.userId, userId)));
  } else {
    await tx.insert(memberships).values({ tenantId: inv.tenantId, userId, role: inv.role, status: "active" });
  }
  await tx.update(teamInvitations).set({ acceptedByUserId: userId, acceptedAt: now }).where(eq(teamInvitations.id, inv.id));
  await recordAudit(asDb(tx), { tenantId: inv.tenantId, actorType: "user", actorId: userId, action: "team.invite_accepted", targetType: "invitation", targetId: inv.id, summary: { role: inv.role } });
}

const newMemberSchema = z.object({
  name: visibleText(1, 120, "Enter your name."),
  password: z.string().min(10, "Use at least 10 characters.").max(200, "Use at most 200 characters."),
});

/** For a person with no account yet. The address comes from the invitation, never from the form. */
export async function acceptInvitationAsNewUser(db: Db, token: string, input: { name: string; password: string }, now = new Date()): Promise<AcceptedInvitation> {
  const parsed = newMemberSchema.safeParse(input);
  if (!parsed.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  const passwordHash = await hashPassword(parsed.data.password);
  try {
    return await db.transaction(async (tx) => {
      const inv = await claimInvitation(tx, token, now);
      const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.email, inv.email)).limit(1);
      if (taken) throw new DomainError("conflict", "An account with this email already exists. Sign in to accept the invitation.");
      const [user] = await tx
        .insert(users)
        // Not marked as confirmed: the inviter is shown the same link, so it does not prove who owns the address.
        .values({ email: inv.email, name: parsed.data.name, passwordHash })
        .returning({ id: users.id });
      await joinTenant(tx, inv, user!.id, now);
      const session = await createSession(tx, user!.id, inv.tenantId);
      return { ...session, tenantId: inv.tenantId };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "An account with this email already exists. Sign in to accept the invitation.");
    throw e;
  }
}

/** For a person who already has an account with the invited address: proves the password, then joins. */
export async function acceptInvitationWithPassword(db: Db, token: string, password: string, now = new Date()): Promise<AcceptedInvitation> {
  if (!token || token.length > 200 || password.length > 200) throw new DomainError("validation", INVALID_INVITE);
  const [invRow] = await db
    .select({ email: teamInvitations.email })
    .from(teamInvitations)
    .where(and(eq(teamInvitations.tokenHash, sha256(token)), eq(teamInvitations.status, "pending"), gt(teamInvitations.expiresAt, now)))
    .limit(1);
  if (!invRow) throw new DomainError("validation", INVALID_INVITE);
  const [user] = await db.select().from(users).where(eq(users.email, invRow.email)).limit(1);
  if (!user) {
    await hashPassword(password); // comparable time
    throw new DomainError("unauthenticated", "The password is incorrect.", { password: "The password is incorrect." });
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    throw new DomainError("unauthenticated", "The password is incorrect.", { password: "The password is incorrect." });
  }
  return joinExistingUser(db, token, user.id, now);
}

/** For a signed-in person. Their account address must equal the invited address. */
export async function acceptInvitationAsSignedInUser(db: Db, token: string, userId: string, now = new Date()): Promise<AcceptedInvitation> {
  return joinExistingUser(db, token, userId, now);
}

async function joinExistingUser(db: Db, token: string, userId: string, now: Date): Promise<AcceptedInvitation> {
  return db.transaction(async (tx) => {
    const [user] = await tx.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new DomainError("unauthenticated", "Sign in to accept the invitation.");
    const inv = await claimInvitation(tx, token, now);
    if (inv.email !== user.email) {
      // Rolls the claim back: the link stays usable for the right person.
      throw new DomainError("forbidden", `This invitation was sent to a different address than the one you are signed in with.`);
    }
    await joinTenant(tx, inv, userId, now);
    const session = await createSession(tx, userId, inv.tenantId);
    return { ...session, tenantId: inv.tenantId };
  });
}

