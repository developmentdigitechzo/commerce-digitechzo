import { and, asc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { memberships, sessions, stores, tenants, users, type Role } from "@/server/db/schema";
import { hashPassword, randomToken, sha256, verifyPassword } from "@/server/security/crypto";
import type { TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { visibleText, zodFieldErrors } from "./validation";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const signUpSchema = z.object({
  name: visibleText(1, 120, "Enter your name."),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  password: z
    .string()
    .min(10, "Use at least 10 characters.")
    .max(200, "Use at most 200 characters."),
  organizationName: visibleText(1, 120, "Enter your business or organization name."),
});
export type SignUpInput = z.input<typeof signUpSchema>;

export const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  password: z.string().min(1, "Enter your password.").max(200),
});

export interface CreatedSession {
  token: string;
  expiresAt: Date;
  userId: string;
}

export async function createSession(
  db: Pick<Db, "insert">,
  userId: string,
  tenantId: string | null,
): Promise<CreatedSession> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({ id: sha256(token), userId, activeTenantId: tenantId, expiresAt });
  return { token, expiresAt, userId };
}

/** Sign-up creates the user, their tenant (organization) and the Owner membership atomically. */
export async function signUp(db: Db, input: SignUpInput): Promise<CreatedSession & { tenantId: string }> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  const passwordHash = await hashPassword(data.password);

  const duplicate = () =>
    new DomainError("conflict", "An account with this email already exists. Sign in instead.", {
      email: "An account with this email already exists.",
    });

  try {
    // Session is created inside the same transaction: either everything exists or nothing does.
    return await db.transaction(async (tx) => {
    const existing = await tx.select({ id: users.id }).from(users).where(eq(users.email, data.email)).limit(1);
    if (existing.length > 0) throw duplicate();
    const [user] = await tx
      .insert(users)
      .values({ email: data.email, name: data.name, passwordHash })
      .returning({ id: users.id });
    const [tenant] = await tx.insert(tenants).values({ name: data.organizationName }).returning({ id: tenants.id });
    await tx.insert(memberships).values({ tenantId: tenant!.id, userId: user!.id, role: "owner" });
    await recordAudit(tx as unknown as Db, {
      tenantId: tenant!.id,
      actorType: "user",
      actorId: user!.id,
      action: "tenant.created",
      targetType: "tenant",
      targetId: tenant!.id,
    });
    const session = await createSession(tx, user!.id, tenant!.id);
    return { ...session, tenantId: tenant!.id };
    });
  } catch (e) {
    // Two concurrent sign-ups with the same email: the loser hits the unique constraint.
    if (isUniqueViolation(e)) throw duplicate();
    throw e;
  }
}

function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e, depth = 0; cur && depth < 4; depth++) {
    if ((cur as { code?: unknown }).code === "23505") return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

/** Generic failure message so the response does not reveal which emails exist. */
const INVALID_LOGIN = "The email or password is incorrect.";

export async function signIn(db: Db, input: { email: string; password: string }, returnTo: string | null = null): Promise<CreatedSession> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  }
  const [user] = await db.select().from(users).where(eq(users.email, parsed.data.email)).limit(1);
  if (!user) {
    // Spend comparable time to avoid a timing oracle on account existence.
    await hashPassword(parsed.data.password);
    throw new DomainError("unauthenticated", INVALID_LOGIN);
  }
  const ok = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!ok) throw new DomainError("unauthenticated", INVALID_LOGIN);

  // Deterministic choice among workspaces that are still usable (active membership + active tenant).
  const [membership] = await db
    .select({ tenantId: memberships.tenantId })
    .from(memberships)
    .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
    .where(and(eq(memberships.userId, user.id), eq(memberships.status, "active"), eq(tenants.status, "active")))
    .orderBy(asc(memberships.createdAt))
    .limit(1);
  // Coming back to a store page: open the workspace that store is in, when this person belongs to it.
  const storeId = /^\/app\/stores\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:[/?]|$)/.exec(returnTo ?? "")?.[1];
  const [home] = storeId
    ? await db
        .select({ tenantId: memberships.tenantId })
        .from(memberships)
        .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
        .innerJoin(stores, eq(stores.tenantId, memberships.tenantId))
        .where(and(eq(stores.id, storeId), eq(memberships.userId, user.id), eq(memberships.status, "active"), eq(tenants.status, "active")))
        .limit(1)
    : [];
  return createSession(db, user.id, home?.tenantId ?? membership?.tenantId ?? null);
}

export async function signOut(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sha256(token)));
}

export interface SessionInfo {
  sessionId: string;
  user: { id: string; name: string; email: string; emailVerified: boolean };
  /** Present only when the user still holds an active membership in the session's tenant. */
  context: (TenantContext & { tenantName: string }) | null;
  activeStoreId: string | null;
}

/**
 * Resolves a raw session token into the user and an authorized tenant context.
 * Membership is re-checked on every request so revoked access takes effect immediately.
 */
export async function resolveSession(db: Db, token: string): Promise<SessionInfo | null> {
  if (!token || token.length > 200) return null;
  const id = sha256(token);
  const [row] = await db
    .select({
      sessionId: sessions.id,
      activeTenantId: sessions.activeTenantId,
      activeStoreId: sessions.activeStoreId,
      userId: users.id,
      name: users.name,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!row) return null;

  let context: SessionInfo["context"] = null;
  if (row.activeTenantId) {
    const [m] = await db
      .select({ role: memberships.role, tenantName: tenants.name })
      .from(memberships)
      .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
      .where(
        and(
          eq(memberships.tenantId, row.activeTenantId),
          eq(memberships.userId, row.userId),
          eq(memberships.status, "active"),
          eq(tenants.status, "active"),
        ),
      )
      .limit(1);
    if (m) {
      context = { userId: row.userId, tenantId: row.activeTenantId, role: m.role as Role, tenantName: m.tenantName };
    }
  }

  return {
    sessionId: row.sessionId,
    user: { id: row.userId, name: row.name, email: row.email, emailVerified: row.emailVerifiedAt !== null },
    context,
    activeStoreId: context ? row.activeStoreId : null,
  };
}

/** Remembers the last selected store. Caller must have verified the store belongs to the tenant. */
export async function setActiveStore(db: Db, sessionId: string, storeId: string | null): Promise<void> {
  let inTenant;
  if (storeId) {
    // Defence in depth: the store must belong to the session's active tenant, whatever the caller checked.
    const [s] = await db.select({ tenantId: sessions.activeTenantId }).from(sessions).where(eq(sessions.id, sessionId)).limit(1);
    if (!s?.tenantId) throw new DomainError("not_found", "Store not found.");
    const [st] = await db.select({ id: stores.id }).from(stores).where(and(eq(stores.id, storeId), eq(stores.tenantId, s.tenantId))).limit(1);
    if (!st) throw new DomainError("not_found", "Store not found.");
    inTenant = eq(sessions.activeTenantId, s.tenantId); // a workspace switch in between wins
  }
  await db.update(sessions).set({ activeStoreId: storeId }).where(and(eq(sessions.id, sessionId), inTenant));
}

export interface Workspace {
  id: string;
  name: string;
}

/** Every workspace this person can open now (active membership in an active workspace). */
export async function listWorkspaces(db: Db, userId: string): Promise<Workspace[]> {
  return db
    .select({ id: tenants.id, name: tenants.name })
    .from(memberships)
    .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, "active"), eq(tenants.status, "active")))
    .orderBy(asc(memberships.createdAt))
    .limit(50);
}

/** Moves this session to another of the person's own workspaces. Any other id reads as missing. */
export async function switchWorkspace(db: Db, session: SessionInfo, tenantId: string): Promise<void> {
  const allowed = await listWorkspaces(db, session.user.id);
  if (!allowed.some((w) => w.id === tenantId)) throw new DomainError("not_found", "Workspace not found.");
  await db.update(sessions).set({ activeTenantId: tenantId, activeStoreId: null }).where(eq(sessions.id, session.sessionId));
}
