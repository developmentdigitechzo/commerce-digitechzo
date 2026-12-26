/**
 * Buyer (shopper) identity for ONE store. Separate from merchant users: different tables, different cookie,
 * different session resolver. The same email at two stores is two unrelated accounts.
 *
 * Security rules (see docs/ARCHITECTURE.md "Buyer accounts"):
 * - Sign-up answers the same way for new and existing addresses and never signs anyone in.
 * - An account works only after its email is confirmed. Confirming needs the link AND the account password,
 *   so a stranger who pre-registered someone's address can never end up holding a confirmed account.
 * - Sign-in gives one generic error (unknown email, wrong password and "not confirmed yet" look the same) and
 *   always spends a password hash.
 * - Tokens: 256 random bits, only sha256 stored, single use (one conditional UPDATE), reset 1 h, verify 48 h.
 * - Guest orders are attached only after the email is verified (buyer-orders.ts).
 */
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { buyerAccounts, buyerSessions, buyerTokens, consentRecords, storeCustomers, type BuyerAccount, type BuyerTokenPurpose, type Store } from "@/server/db/schema";
import { oneLine } from "@/server/email/templates";
import { hashPassword, randomToken, sha256, verifyPassword } from "@/server/security/crypto";
import { recordAudit } from "./audit";
import { enqueueEmail } from "./email-outbox";
import { DomainError } from "./errors";
import { visibleText, zodFieldErrors } from "./validation";

export const BUYER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const BUYER_RESET_TTL_MS = 60 * 60 * 1000;
export const BUYER_VERIFY_TTL_MS = 48 * 60 * 60 * 1000;
export const BUYER_RESET_MAX_PER_HOUR = 3;
export const BUYER_VERIFY_MAX_PER_DAY = 5;

export type BuyerStore = Pick<Store, "id" | "tenantId" | "name" | "slug">;

/** Server-resolved identity of a signed-in shopper. Never built from request input. */
export interface BuyerContext {
  accountId: string;
  tenantId: string;
  storeId: string;
  email: string;
  name: string;
  phone: string | null;
  customerId: string | null;
  deletionRequestedAt: Date | null;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const asDb = (tx: Tx) => tx as unknown as Db;

const emailSchema = z.string().trim().toLowerCase().max(254).refine((v) => z.email().safeParse(v).success, "Enter a valid email address.");
const passwordSchema = z.string().min(10, "Use at least 10 characters.").max(200, "Use at most 200 characters.");
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
export const buyerPhoneSchema = z.preprocess(
  blank,
  z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s().-]/g, ""))
    .refine((v) => /^\+?[0-9]{7,15}$/.test(v), "Enter a valid phone number (7 to 15 digits).")
    .optional(),
);
const signUpSchema = z.object({ name: visibleText(2, 100, "Enter your name."), email: emailSchema, password: passwordSchema, phone: buyerPhoneSchema });

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(r.error));
  return r.data;
}

const scopeOf = (store: BuyerStore) => and(eq(buyerAccounts.tenantId, store.tenantId), eq(buyerAccounts.storeId, store.id));

async function findAccount(db: Pick<Db, "select">, store: BuyerStore, email: string): Promise<BuyerAccount | undefined> {
  const [a] = await db.select().from(buyerAccounts).where(and(scopeOf(store), eq(buyerAccounts.email, email))).limit(1);
  return a;
}

/** Revokes older unused tokens of this kind; returns how many were created inside the window. */
async function supersedeAndCount(tx: Tx, a: BuyerAccount, purpose: BuyerTokenPurpose, windowMs: number, now: Date, keepOld = false): Promise<number> {
  const mine = and(eq(buyerTokens.tenantId, a.tenantId), eq(buyerTokens.storeId, a.storeId), eq(buyerTokens.accountId, a.id), eq(buyerTokens.purpose, purpose));
  const [c] = await tx.select({ n: sql<number>`count(*)::int` }).from(buyerTokens).where(and(mine, gt(buyerTokens.createdAt, new Date(now.getTime() - windowMs))));
  if (!keepOld) await tx.update(buyerTokens).set({ usedAt: now }).where(and(mine, isNull(buyerTokens.usedAt)));
  return c?.n ?? 0;
}

async function issueVerification(tx: Tx, store: BuyerStore, a: BuyerAccount, linkBase: string, now: Date, keepOld = false): Promise<void> {
  // Count first: a refused resend must not kill the link already in the mailbox.
  const recent = await supersedeAndCount(tx, a, "email_verify", 24 * 60 * 60 * 1000, now, true);
  if (recent >= BUYER_VERIFY_MAX_PER_DAY) return; // silently bounded: same response, no new mail
  if (!keepOld) await supersedeAndCount(tx, a, "email_verify", 0, now);
  const token = randomToken(32);
  const [row] = await tx
    .insert(buyerTokens)
    .values({ tenantId: a.tenantId, storeId: a.storeId, accountId: a.id, purpose: "email_verify", tokenHash: sha256(token), email: a.email, expiresAt: new Date(now.getTime() + BUYER_VERIFY_TTL_MS) })
    .returning({ id: buyerTokens.id });
  await enqueueEmail(
    tx,
    {
      idempotencyKey: `buyer_email_verify:${row!.id}`,
      templateId: "buyer_email_verify",
      to: a.email,
      tenantId: a.tenantId,
      variables: { recipientName: oneLine(a.name), storeName: oneLine(store.name, "the store"), verifyUrl: `${linkBase}/account/verify/${token}` },
    },
    now,
  );
}

/**
 * Creates the account (unconfirmed) and queues a confirmation link. ALWAYS resolves the same way: existing
 * confirmed accounts get an "you already have an account" email instead, existing unconfirmed ones are
 * overwritten by the newest sign-up (name, password) and get a fresh link. Nobody is signed in here.
 */
export async function buyerSignUp(db: Db, store: BuyerStore, input: unknown, linkBase: string, now = new Date()): Promise<void> {
  const data = parse(signUpSchema, input);
  const passwordHash = await hashPassword(data.password);
  await db.transaction(async (tx) => {
    const existing = await findAccount(tx, store, data.email);
    if (existing?.emailVerifiedAt) {
      // At most one notice per address per day (the day is part of the idempotency key).
      await enqueueEmail(
        tx,
        {
          idempotencyKey: `buyer_account_exists:${existing.id}:${now.toISOString().slice(0, 10)}`,
          templateId: "buyer_account_exists",
          to: existing.email,
          tenantId: existing.tenantId,
          variables: { recipientName: oneLine(existing.name), storeName: oneLine(store.name, "the store"), signInUrl: `${linkBase}/account/login` },
        },
        now,
      );
      return;
    }
    let account = existing;
    if (account) {
      [account] = await tx
        .update(buyerAccounts)
        .set({ name: data.name, phone: data.phone ?? null, passwordHash, updatedAt: now })
        .where(and(scopeOf(store), eq(buyerAccounts.id, account.id), isNull(buyerAccounts.emailVerifiedAt)))
        .returning();
    } else {
      [account] = await tx
        .insert(buyerAccounts)
        .values({ tenantId: store.tenantId, storeId: store.id, email: data.email, name: data.name, phone: data.phone ?? null, passwordHash })
        .onConflictDoNothing()
        .returning();
    }
    if (!account) return; // lost a race with another sign-up for the same address: that one sent the mail
    await issueVerification(tx, store, account, linkBase, now);
  });
}

export interface BuyerSession {
  token: string;
  expiresAt: Date;
  accountId: string;
}

async function createBuyerSession(db: Pick<Db, "insert">, a: Pick<BuyerAccount, "id" | "tenantId" | "storeId">, now: Date): Promise<BuyerSession> {
  const token = randomToken(32);
  const expiresAt = new Date(now.getTime() + BUYER_SESSION_TTL_MS);
  await db.insert(buyerSessions).values({ id: sha256(`buyer-session:${token}`), tenantId: a.tenantId, storeId: a.storeId, accountId: a.id, expiresAt });
  return { token, expiresAt, accountId: a.id };
}

/** Links the account to the store's customer record for its (now proven) email, creating one when missing. */
async function linkCustomer(tx: Tx, a: BuyerAccount): Promise<void> {
  if (a.customerId) return;
  const where = and(eq(storeCustomers.tenantId, a.tenantId), eq(storeCustomers.storeId, a.storeId), eq(storeCustomers.email, a.email));
  let [c] = await tx.select({ id: storeCustomers.id }).from(storeCustomers).where(where).limit(1);
  if (!c) {
    [c] = await tx.insert(storeCustomers).values({ tenantId: a.tenantId, storeId: a.storeId, email: a.email, name: a.name }).onConflictDoNothing().returning({ id: storeCustomers.id });
    if (!c) [c] = await tx.select({ id: storeCustomers.id }).from(storeCustomers).where(where).limit(1);
  }
  if (c) await tx.update(buyerAccounts).set({ customerId: c.id }).where(and(eq(buyerAccounts.tenantId, a.tenantId), eq(buyerAccounts.storeId, a.storeId), eq(buyerAccounts.id, a.id)));
}

const INVALID_VERIFY = "This confirmation link is invalid or has expired, or the password is not the one you chose. Sign up again to get a new link.";
const INVALID_RESET = "This reset link is invalid or has expired. Request a new one.";
export const INVALID_BUYER_LOGIN = "Email or password is incorrect, or the email address is not confirmed yet. If you just signed up, open the link we emailed you first.";

function assertToken(token: string, message: string) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new DomainError("validation", message);
}

/** Peek (no state change) so the page can say whether a link can still be used. Store-scoped. */
export async function buyerTokenUsable(db: Db, store: BuyerStore, purpose: BuyerTokenPurpose, token: string, now = new Date()): Promise<boolean> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return false;
  const [row] = await db
    .select({ id: buyerTokens.id })
    .from(buyerTokens)
    .where(and(eq(buyerTokens.tenantId, store.tenantId), eq(buyerTokens.storeId, store.id), eq(buyerTokens.tokenHash, sha256(token)), eq(buyerTokens.purpose, purpose), isNull(buyerTokens.usedAt), gt(buyerTokens.expiresAt, now)))
    .limit(1);
  return Boolean(row);
}

/**
 * Confirms the email: needs the one-time link AND the account password. A wrong password does not consume the
 * link. On success the account is confirmed, linked to the store's customer record and signed in.
 */
export async function buyerVerifyEmail(db: Db, store: BuyerStore, token: string, password: string, now = new Date()): Promise<BuyerSession> {
  assertToken(token, INVALID_VERIFY);
  const live = and(eq(buyerTokens.tenantId, store.tenantId), eq(buyerTokens.storeId, store.id), eq(buyerTokens.tokenHash, sha256(token)), eq(buyerTokens.purpose, "email_verify"), isNull(buyerTokens.usedAt), gt(buyerTokens.expiresAt, now));
  const [peek] = await db.select({ accountId: buyerTokens.accountId, email: buyerTokens.email }).from(buyerTokens).where(live).limit(1);
  const [account] = peek ? await db.select().from(buyerAccounts).where(and(scopeOf(store), eq(buyerAccounts.id, peek.accountId), eq(buyerAccounts.email, peek.email))).limit(1) : [];
  if (!account) {
    await hashPassword(String(password).slice(0, 200)); // comparable work for a dead link
    throw new DomainError("validation", INVALID_VERIFY);
  }
  if (!(await verifyPassword(String(password).slice(0, 200), account.passwordHash))) throw new DomainError("validation", INVALID_VERIFY);
  return db.transaction(async (tx) => {
    const [claimed] = await tx.update(buyerTokens).set({ usedAt: now }).where(live).returning({ id: buyerTokens.id });
    if (!claimed) throw new DomainError("validation", INVALID_VERIFY);
    // The password must still be the one just checked (a newer sign-up for this address would have replaced it).
    const [fresh] = await tx
      .update(buyerAccounts)
      .set({ emailVerifiedAt: sql`coalesce(${buyerAccounts.emailVerifiedAt}, ${now.toISOString()}::timestamptz)`, updatedAt: now })
      .where(and(scopeOf(store), eq(buyerAccounts.id, account.id), eq(buyerAccounts.passwordHash, account.passwordHash)))
      .returning();
    if (!fresh) throw new DomainError("validation", INVALID_VERIFY);
    await supersedeAndCount(tx, fresh, "email_verify", 0, now);
    await linkCustomer(tx, fresh);
    await recordAudit(asDb(tx), { tenantId: fresh.tenantId, storeId: fresh.storeId, actorType: "system", actorId: null, action: "buyer.email_verified", targetType: "buyer_account", targetId: fresh.id });
    return createBuyerSession(tx, fresh, now);
  });
}

export async function buyerSignIn(db: Db, store: BuyerStore, input: { email: string; password: string }, linkBase: string, now = new Date()): Promise<BuyerSession> {
  const data = parse(z.object({ email: emailSchema, password: z.string().min(1, "Enter your password.").max(200) }), input);
  const account = await findAccount(db, store, data.email);
  if (!account) {
    await hashPassword(data.password); // same work as a real check: no timing oracle
    throw new DomainError("unauthenticated", INVALID_BUYER_LOGIN);
  }
  if (!(await verifyPassword(data.password, account.passwordHash))) throw new DomainError("unauthenticated", INVALID_BUYER_LOGIN);
  if (!account.emailVerifiedAt) {
    // Right password, unconfirmed address: quietly send a fresh link (bounded). The answer stays generic, so the
    // earlier link must keep working: nobody is told it was replaced. Confirming with any of them ends them all.
    await db.transaction((tx) => issueVerification(tx, store, account, linkBase, now, true));
    throw new DomainError("unauthenticated", INVALID_BUYER_LOGIN);
  }
  return createBuyerSession(db, account, now);
}

const sessionId = (token: string) => sha256(`buyer-session:${token}`);

export async function buyerSignOut(db: Db, store: Pick<BuyerStore, "id" | "tenantId">, token: string): Promise<void> {
  if (!token || token.length > 200) return;
  await db.delete(buyerSessions).where(and(eq(buyerSessions.id, sessionId(token)), eq(buyerSessions.tenantId, store.tenantId), eq(buyerSessions.storeId, store.id)));
}

/**
 * Cookie token + the store resolved from the route -> buyer context. A session of another store (even of the
 * same merchant) or a merchant session token resolves to null.
 */
export async function resolveBuyerSession(db: Db, store: Pick<BuyerStore, "id" | "tenantId">, token: string | null | undefined, now = new Date()): Promise<BuyerContext | null> {
  if (!token || token.length > 200) return null;
  const [row] = await db
    .select({ a: buyerAccounts })
    .from(buyerSessions)
    .innerJoin(buyerAccounts, and(eq(buyerAccounts.tenantId, buyerSessions.tenantId), eq(buyerAccounts.storeId, buyerSessions.storeId), eq(buyerAccounts.id, buyerSessions.accountId)))
    .where(and(eq(buyerSessions.id, sessionId(token)), eq(buyerSessions.tenantId, store.tenantId), eq(buyerSessions.storeId, store.id), gt(buyerSessions.expiresAt, now)))
    .limit(1);
  if (!row || !row.a.emailVerifiedAt) return null;
  return toContext(row.a);
}

function toContext(a: BuyerAccount): BuyerContext {
  return { accountId: a.id, tenantId: a.tenantId, storeId: a.storeId, email: a.email, name: a.name, phone: a.phone, customerId: a.customerId, deletionRequestedAt: a.deletionRequestedAt };
}

const mine = (ctx: BuyerContext) => and(eq(buyerAccounts.tenantId, ctx.tenantId), eq(buyerAccounts.storeId, ctx.storeId), eq(buyerAccounts.id, ctx.accountId));

/* ---------------------------------------------------------- password reset */

/** Same outcome for known and unknown addresses. Only a malformed address is reported. */
export async function requestBuyerPasswordReset(db: Db, store: BuyerStore, emailInput: string, linkBase: string, now = new Date()): Promise<void> {
  const email = emailSchema.safeParse(emailInput);
  if (!email.success) throw new DomainError("validation", "Enter a valid email address.", { email: "Enter a valid email address." });
  const account = await findAccount(db, store, email.data);
  const token = randomToken(32);
  if (!account) {
    sha256(token);
    return;
  }
  await db.transaction(async (tx) => {
    // Over the limit nothing is sent, so the links already in the mailbox must keep working.
    const recent = await supersedeAndCount(tx, account, "password_reset", 60 * 60 * 1000, now, true);
    if (recent >= BUYER_RESET_MAX_PER_HOUR) return;
    await supersedeAndCount(tx, account, "password_reset", 0, now);
    const [row] = await tx
      .insert(buyerTokens)
      .values({ tenantId: account.tenantId, storeId: account.storeId, accountId: account.id, purpose: "password_reset", tokenHash: sha256(token), email: account.email, expiresAt: new Date(now.getTime() + BUYER_RESET_TTL_MS) })
      .returning({ id: buyerTokens.id });
    await enqueueEmail(
      tx,
      {
        idempotencyKey: `buyer_password_reset:${row!.id}`,
        templateId: "buyer_password_reset",
        to: account.email,
        tenantId: account.tenantId,
        variables: { recipientName: oneLine(account.name), storeName: oneLine(store.name, "the store"), resetUrl: `${linkBase}/account/reset/${token}` },
      },
      now,
    );
  });
}

/** Receiving the link proves control of the mailbox: the password is replaced, the email confirmed, every session ended. */
export async function resetBuyerPassword(db: Db, store: BuyerStore, token: string, newPassword: string, now = new Date()): Promise<{ accountId: string }> {
  const pw = passwordSchema.safeParse(newPassword);
  if (!pw.success) throw new DomainError("validation", "Please correct the highlighted fields.", { password: pw.error.issues[0]!.message });
  assertToken(token, INVALID_RESET);
  const passwordHash = await hashPassword(pw.data);
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(buyerTokens)
      .set({ usedAt: now })
      .where(and(eq(buyerTokens.tenantId, store.tenantId), eq(buyerTokens.storeId, store.id), eq(buyerTokens.tokenHash, sha256(token)), eq(buyerTokens.purpose, "password_reset"), isNull(buyerTokens.usedAt), gt(buyerTokens.expiresAt, now)))
      .returning({ id: buyerTokens.id, accountId: buyerTokens.accountId, email: buyerTokens.email });
    if (!claimed) throw new DomainError("validation", INVALID_RESET);
    const [a] = await tx
      .update(buyerAccounts)
      .set({ passwordHash, updatedAt: now, emailVerifiedAt: sql`coalesce(${buyerAccounts.emailVerifiedAt}, ${now.toISOString()}::timestamptz)` })
      .where(and(scopeOf(store), eq(buyerAccounts.id, claimed.accountId), eq(buyerAccounts.email, claimed.email)))
      .returning();
    if (!a) throw new DomainError("validation", INVALID_RESET);
    await linkCustomer(tx, a);
    await tx.delete(buyerSessions).where(and(eq(buyerSessions.tenantId, a.tenantId), eq(buyerSessions.storeId, a.storeId), eq(buyerSessions.accountId, a.id)));
    await tx.update(buyerTokens).set({ usedAt: now }).where(and(eq(buyerTokens.tenantId, a.tenantId), eq(buyerTokens.storeId, a.storeId), eq(buyerTokens.accountId, a.id), isNull(buyerTokens.usedAt)));
    await enqueueEmail(tx, { idempotencyKey: `buyer_password_changed:${claimed.id}`, templateId: "buyer_password_changed", to: a.email, tenantId: a.tenantId, variables: { recipientName: oneLine(a.name), storeName: oneLine(store.name, "the store") } }, now);
    await recordAudit(asDb(tx), { tenantId: a.tenantId, storeId: a.storeId, actorType: "system", actorId: null, action: "buyer.password_reset_completed", targetType: "buyer_account", targetId: a.id });
    return { accountId: a.id };
  });
}

/* ------------------------------------------------------------------ profile */

/** Changes the password after re-checking the current one; every OTHER session of the account is ended. */
export async function changeBuyerPassword(db: Db, store: BuyerStore, ctx: BuyerContext, input: { current: string; next: string }, keepToken: string, now = new Date()): Promise<void> {
  const next = passwordSchema.safeParse(input.next);
  if (!next.success) throw new DomainError("validation", "Please correct the highlighted fields.", { next: next.error.issues[0]!.message });
  const [a] = await db.select().from(buyerAccounts).where(mine(ctx)).limit(1);
  if (!a) throw new DomainError("unauthenticated", "Sign in again.");
  if (!(await verifyPassword(String(input.current ?? "").slice(0, 200), a.passwordHash))) {
    throw new DomainError("validation", "Please correct the highlighted fields.", { current: "That is not your current password." });
  }
  const passwordHash = await hashPassword(next.data);
  await db.transaction(async (tx) => {
    await tx.update(buyerAccounts).set({ passwordHash, updatedAt: now }).where(mine(ctx));
    await tx
      .delete(buyerSessions)
      .where(and(eq(buyerSessions.tenantId, ctx.tenantId), eq(buyerSessions.storeId, ctx.storeId), eq(buyerSessions.accountId, ctx.accountId), ne(buyerSessions.id, sessionId(keepToken))));
    await tx.update(buyerTokens).set({ usedAt: now }).where(and(eq(buyerTokens.tenantId, ctx.tenantId), eq(buyerTokens.storeId, ctx.storeId), eq(buyerTokens.accountId, ctx.accountId), isNull(buyerTokens.usedAt)));
    await enqueueEmail(tx, { idempotencyKey: `buyer_password_changed:${ctx.accountId}:${now.getTime()}`, templateId: "buyer_password_changed", to: a.email, tenantId: a.tenantId, variables: { recipientName: oneLine(a.name), storeName: oneLine(store.name, "the store") } }, now);
  });
}

export async function updateBuyerProfile(db: Db, ctx: BuyerContext, input: unknown, now = new Date()): Promise<void> {
  const data = parse(z.object({ name: visibleText(2, 100, "Enter your name."), phone: buyerPhoneSchema }), input);
  await db.update(buyerAccounts).set({ name: data.name, phone: data.phone ?? null, updatedAt: now }).where(mine(ctx));
}

/* ------------------------------------------------------------------ consent */

/** Current marketing consent of the account's (verified) email at this store, read from the customer record. */
export async function getBuyerMarketingConsent(db: Db, ctx: BuyerContext): Promise<boolean> {
  if (!ctx.customerId) return false;
  const [c] = await db
    .select({ on: storeCustomers.marketingConsent })
    .from(storeCustomers)
    .where(and(eq(storeCustomers.tenantId, ctx.tenantId), eq(storeCustomers.storeId, ctx.storeId), eq(storeCustomers.id, ctx.customerId)))
    .limit(1);
  return c?.on ?? false;
}

/**
 * The signed-in buyer (email verified) switches marketing email on or off. Writes BOTH places the platform
 * reads: the customer record and an append-only consent_records row (channel email, purpose marketing).
 * A repeat of the current value changes nothing.
 */
export async function setBuyerMarketingConsent(db: Db, ctx: BuyerContext, granted: boolean, now = new Date()): Promise<boolean> {
  if (!ctx.customerId) throw new DomainError("conflict", "Your account is not linked to a customer record yet. Sign out and in again.");
  return db.transaction(async (tx) => {
    const where = and(eq(storeCustomers.tenantId, ctx.tenantId), eq(storeCustomers.storeId, ctx.storeId), eq(storeCustomers.id, ctx.customerId!));
    const [c] = await tx.select({ on: storeCustomers.marketingConsent }).from(storeCustomers).where(where).for("update").limit(1);
    if (!c) throw new DomainError("not_found", "Customer record not found.");
    if (c.on === granted) return granted;
    await tx.update(storeCustomers).set({ marketingConsent: granted, consentAt: granted ? now : sql`${storeCustomers.consentAt}`, updatedAt: now }).where(where);
    await tx.insert(consentRecords).values({ tenantId: ctx.tenantId, storeId: ctx.storeId, contact: ctx.email, channel: "email", purpose: "marketing", status: granted ? "granted" : "revoked", source: "buyer_account" });
    return granted;
  });
}

/* ------------------------------------------------------ deletion request */

/**
 * Records (or withdraws) a request to delete the account. RULE: nothing is erased automatically. Orders are
 * business records the merchant must keep, so they are never hard-deleted here; the merchant sees the request
 * on the customer page and handles it under their privacy policy. The account keeps working meanwhile.
 */
export async function setBuyerDeletionRequest(db: Db, ctx: BuyerContext, requested: boolean, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const [a] = await tx
      .update(buyerAccounts)
      .set(requested ? { status: "deletion_requested", deletionRequestedAt: now, updatedAt: now } : { status: "active", deletionRequestedAt: null, updatedAt: now })
      .where(and(mine(ctx), eq(buyerAccounts.status, requested ? "active" : "deletion_requested")))
      .returning({ id: buyerAccounts.id });
    if (!a) return; // already in that state
    await recordAudit(asDb(tx), { tenantId: ctx.tenantId, storeId: ctx.storeId, actorType: "system", actorId: null, action: requested ? "buyer.deletion_requested" : "buyer.deletion_request_withdrawn", targetType: "buyer_account", targetId: ctx.accountId });
  });
}
