/**
 * Custom domains for native storefronts (Growth Studio phase A).
 *
 * Truthfulness rules:
 * - A domain's ownership is verified ONLY when the DNS TXT record contains this domain's own token.
 * - SSL cannot be proven from here. `ssl_status` is never set to `active` by this module; the copy says
 *   "SSL is issued by the hosting provider; not verified yet". `domainHealth` calls a domain "Live" only
 *   when DNS is verified AND SSL is active.
 * - The DNS routing target comes from STORE_DOMAIN_TARGET (never hardcoded). If it is missing we say so.
 * - Hostname claims: anyone may ADD a hostname (unproven rows never block anyone); only a VERIFIED row holds it, and
 *   a hostname can be verified by one store at a time (partial unique index). Unverified rows expire after 14 days.
 * - Tenant/store identity is derived server-side. Another tenant's domain id reads as `not_found`; a hostname
 *   already used by anyone else is a generic `conflict` that names nothing about the other account.
 */
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { Resolver } from "node:dns/promises";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { stores, storeDomains, tenants, type Store, type StoreDomain } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { RateLimiter } from "@/server/security/rate-limit";
import { randomToken } from "@/server/security/crypto";
import { getAppUrl } from "@/lib/app-url";
import { hostOfUrl, hostnameDisplay, isApexHost, normalizeRequestHost, validateHostname, wwwSibling } from "@/lib/hostname";
import { SSL_NOT_VERIFIED_COPY } from "@/lib/domain-health";
import { storeOrigin } from "@/lib/storefront-routing";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { getStore } from "./stores";

/** Technical safety bound on rows per store (not a plan limit). */
export const MAX_DOMAINS_PER_STORE = 10;
/** An unverified claim older than this is expired: it never blocks anyone and cannot be verified any more. */
export const CLAIM_EXPIRY_MS = 14 * 24 * 60 * 60 * 1000;
/** A verified domain is re-checked at most this often, and downgraded after this many missing-record checks in a row. */
export const REVERIFY_EVERY_MS = 24 * 60 * 60 * 1000;
export const REVERIFY_FAILURES_TO_DOWNGRADE = 3;
export const VERIFY_TXT_PREFIX = "_digitechzo-verify";
export const VERIFY_VALUE_PREFIX = "digitechzo-verify=";

/** 5 checks in a burst per store, then one more every 30 seconds. DNS lookups are slow and cost the network. */
export const verifyLimiter = new RateLimiter(5, 1 / 30, 10_000, "domain_verify");

/* ------------------------------------------------------------- DNS resolver */

export interface DnsResolver {
  /** TXT records, each as the list of string chunks DNS returns. Throws with a `.code` (ENOTFOUND, ENODATA, ETIMEOUT, ...). */
  resolveTxt(name: string): Promise<string[][]>;
}

/** Default resolver: the system's DNS with a short timeout. Tests inject a fake instead. */
export const systemDnsResolver: DnsResolver = {
  async resolveTxt(name) {
    const resolver = new Resolver({ timeout: 3000, tries: 2 });
    return resolver.resolveTxt(name);
  },
};

const DEFINITIVE_MISSING = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN", "NOTFOUND"]);

/* ------------------------------------------------------------------ helpers */

function parseId(id: string, what: string): string {
  if (!z.uuid().safeParse(id).success) throw new DomainError("not_found", `${what} not found.`);
  return id;
}

async function nativeStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  authorize(ctx, "storefront.manage");
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Only DigiTechzo stores have a storefront.");
  return store;
}

function hostnameRules() {
  return { rootDomain: process.env.STORE_ROOT_DOMAIN ?? "", appHost: hostOfUrl(getAppUrl()) };
}

async function loadDomain(db: Db, ctx: TenantContext, domainId: string): Promise<StoreDomain> {
  const [row] = await db
    .select()
    .from(storeDomains)
    .where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.id, parseId(domainId, "Domain"))))
    .limit(1);
  if (!row) throw new DomainError("not_found", "Domain not found.");
  return row;
}

/** Expiry applies only to claims that were NEVER verified. A domain that was proven once and later downgraded can always be re-checked. */
export function isExpiredClaim(d: Pick<StoreDomain, "dnsStatus" | "createdAt" | "lastVerifiedAt">, now: Date = new Date()): boolean {
  return d.dnsStatus !== "verified" && !d.lastVerifiedAt && now.getTime() - d.createdAt.getTime() > CLAIM_EXPIRY_MS;
}

/** SQL twin of `isExpiredClaim` (never verified, not verified now, older than the expiry window). */
function expiredClaimSql(now: Date) {
  const cutoff = new Date(now.getTime() - CLAIM_EXPIRY_MS);
  return and(sql`${storeDomains.dnsStatus} <> 'verified'`, isNull(storeDomains.lastVerifiedAt), lt(storeDomains.createdAt, cutoff));
}

/** SQLSTATE 23505 anywhere in the error chain (drivers wrap the original error in `cause`). */
function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e, i = 0; cur && i < 5; i++) {
    if ((cur as { code?: string }).code === "23505") return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

/** Serialises writers of one store's rows (caps, primary flag). FOR NO KEY UPDATE does not block FK checks of inserts. */
async function lockStore(tx: Db, tenantId: string, storeId: string): Promise<void> {
  await tx.select({ id: stores.id }).from(stores).where(and(eq(stores.tenantId, tenantId), eq(stores.id, storeId))).for("no key update");
}

const IN_USE = "This domain cannot be added because it is already in use.";

export const txtRecordName = (hostname: string) => `${VERIFY_TXT_PREFIX}.${hostname}`;
export const txtRecordValue = (token: string) => `${VERIFY_VALUE_PREFIX}${token}`;

/* -------------------------------------------------------------- merchant API */

export async function addCustomDomain(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  input: string,
  opts: { acknowledgeIdn?: boolean } = {},
): Promise<StoreDomain> {
  authorize(ctx, "domain.manage");
  const store = await nativeStore(db, ctx, storeId);
  const check = validateHostname(input, hostnameRules());
  if (!check.ok) throw new DomainError("validation", check.error, { hostname: check.error });
  const shown = hostnameDisplay(check.hostname);
  if (shown.isIdn && !opts.acknowledgeIdn) {
    const msg = `This domain uses international characters: ${shown.unicode} (stored as ${shown.punycode}). Tick the box to confirm you own this exact domain.`;
    throw new DomainError("validation", msg, { acknowledgeIdn: msg });
  }

  try {
    return await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await lockStore(t, ctx.tenantId, store.id);
      const now = new Date();
      // Only VERIFIED rows (anyone's) and this store's own row can matter. Other tenants' unproven claims never block.
      const rows = await t
        .select()
        .from(storeDomains)
        .where(and(eq(storeDomains.hostname, check.hostname), or(eq(storeDomains.storeId, store.id), eq(storeDomains.dnsStatus, "verified"))))
        .limit(5);
      const own = rows.find((r) => r.storeId === store.id && r.tenantId === ctx.tenantId);
      if (own && !isExpiredClaim(own, now)) {
        throw new DomainError("conflict", "This domain is already on your list.", { hostname: "This domain is already on your list." });
      }
      if (rows.some((r) => r.dnsStatus === "verified" && r.id !== own?.id)) {
        throw new DomainError("conflict", IN_USE, { hostname: "This domain is already in use." });
      }
      if (own) {
        // Expired and never proven: "add again" replaces it with a fresh row and a new token.
        await t.delete(storeDomains).where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.id, own.id)));
      }
      const [{ n } = { n: 0 }] = await t
        .select({ n: sql<number>`count(*)`.mapWith(Number) })
        .from(storeDomains)
        .where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.storeId, store.id), sql`not (${expiredClaimSql(now)})`));
      if (n >= MAX_DOMAINS_PER_STORE) throw new DomainError("limit_reached", `A store can have at most ${MAX_DOMAINS_PER_STORE} custom domains. Remove one first.`);

      const [row] = await t
        .insert(storeDomains)
        .values({ tenantId: ctx.tenantId, storeId: store.id, hostname: check.hostname, kind: "custom", verificationToken: randomToken(16) })
        .returning();
      if (!row) throw new DomainError("conflict", IN_USE, { hostname: "This domain is already in use." });
      await recordAudit(t, {
        tenantId: ctx.tenantId,
        storeId: store.id,
        actorType: "user",
        actorId: ctx.userId,
        action: own ? "domain.re_added" : "domain.added",
        targetType: "store_domain",
        targetId: row.id,
        summary: { hostname: row.hostname },
      });
      return row;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", IN_USE, { hostname: "This domain is already in use." });
    throw e;
  }
}

export interface DomainListing {
  store: Store;
  /** Address every store has; derived from the slug, always available. */
  platformHost: string | null;
  /** True while the platform address is the canonical one: no verified, primary domain has an ACTIVE certificate yet. */
  platformIsPrimary: boolean;
  /** A verified domain is chosen as main but its certificate is not confirmed, so the platform address still leads. */
  primaryWaitingForCertificate: boolean;
  domains: DomainRow[];
}
/** `expired`: never proven within 14 days; it blocks nobody and can only be added again. */
export type DomainRow = StoreDomain & { expired: boolean };

/** Host of the platform address (`<slug>.<STORE_ROOT_DOMAIN>`) or null when host mode is not configured. */
export function platformHostOf(slug: string | null): string | null {
  if (!slug) return null;
  const origin = storeOrigin(slug, process.env.STORE_ROOT_DOMAIN ?? "");
  return origin ? origin.replace(/^https?:\/\//, "") : null;
}

export async function listDomains(db: Db, ctx: TenantContext, storeId: string): Promise<DomainListing> {
  const store = await nativeStore(db, ctx, storeId);
  const domains = await db
    .select()
    .from(storeDomains)
    .where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.storeId, store.id)))
    .orderBy(asc(storeDomains.createdAt), asc(storeDomains.id))
    .limit(MAX_DOMAINS_PER_STORE + 5);
  const now = new Date();
  const canonical = domains.some((d) => d.isPrimary && d.dnsStatus === "verified" && d.sslStatus === "active");
  const waiting = !canonical && domains.some((d) => d.isPrimary && d.dnsStatus === "verified");
  return {
    store,
    platformHost: platformHostOf(store.slug),
    platformIsPrimary: !canonical,
    primaryWaitingForCertificate: waiting,
    domains: domains.map((d) => ({ ...d, expired: isExpiredClaim(d, now) })),
  };
}

export async function removeDomain(db: Db, ctx: TenantContext, domainId: string): Promise<void> {
  authorize(ctx, "domain.manage");
  authorize(ctx, "storefront.manage");
  const d = await loadDomain(db, ctx, domainId);
  await db.delete(storeDomains).where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.id, d.id)));
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: d.storeId,
    actorType: "user",
    actorId: ctx.userId,
    action: "domain.removed",
    targetType: "store_domain",
    targetId: d.id,
    summary: { hostname: d.hostname, wasPrimary: d.isPrimary },
  });
}

/** Makes a VERIFIED custom domain primary, or `"platform"` to go back to the platform address. */
export async function setPrimary(db: Db, ctx: TenantContext, storeId: string, domainId: string | "platform"): Promise<void> {
  authorize(ctx, "domain.manage");
  const store = await nativeStore(db, ctx, storeId);
  let target: StoreDomain | null = null;
  if (domainId !== "platform") {
    target = await loadDomain(db, ctx, domainId);
    if (target.storeId !== store.id) throw new DomainError("not_found", "Domain not found.");
    if (target.dnsStatus !== "verified") throw new DomainError("validation", "Only a domain whose DNS is verified can be made primary. Check its DNS first.");
  }
  try {
    await db.transaction(async (tx) => {
      // Two concurrent calls for one store queue here instead of colliding on the one-primary index.
      await lockStore(tx as unknown as Db, ctx.tenantId, store.id);
      await tx
        .update(storeDomains)
        .set({ isPrimary: false, updatedAt: new Date() })
        .where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.storeId, store.id), eq(storeDomains.isPrimary, true)));
      if (target) {
        const done = await tx
          .update(storeDomains)
          .set({ isPrimary: true, updatedAt: new Date() })
          .where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.id, target.id), eq(storeDomains.dnsStatus, "verified")))
          .returning({ id: storeDomains.id });
        if (done.length === 0) throw new DomainError("validation", "Only a domain whose DNS is verified can be made primary. Check its DNS first.");
      }
      await recordAudit(tx as unknown as Db, {
        tenantId: ctx.tenantId,
        storeId: store.id,
        actorType: "user",
        actorId: ctx.userId,
        action: "domain.primary_set",
        targetType: "store_domain",
        targetId: target?.id,
        summary: { hostname: target?.hostname ?? "platform" },
      });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "The main address was changed at the same moment. Refresh the page and try again.");
    throw e;
  }
}

export interface DnsRecordInstruction {
  type: "TXT" | "CNAME" | "A" | "AAAA";
  name: string;
  value: string;
}
export interface DomainInstructions {
  hostname: string;
  ownership: DnsRecordInstruction;
  routing: { configured: true; record: DnsRecordInstruction; note: string } | { configured: false; note: string };
  sslNote: string;
}

/** The routing target comes from STORE_DOMAIN_TARGET only. */
export function domainRoutingTarget(): { type: "CNAME" | "A" | "AAAA"; value: string } | null {
  const raw = (process.env.STORE_DOMAIN_TARGET ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!raw) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw)) return { type: "A", value: raw };
  if (/^[0-9a-f:]+$/.test(raw) && raw.includes(":")) return { type: "AAAA", value: raw };
  if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(raw)) return { type: "CNAME", value: raw };
  return null;
}

/** Pure: the DNS records a merchant must add for one domain. Routing comes from STORE_DOMAIN_TARGET only. */
export function instructionsFor(d: Pick<StoreDomain, "hostname" | "verificationToken">): DomainInstructions {
  const target = domainRoutingTarget();
  const isRootLike = isApexHost(d.hostname);
  return {
    hostname: d.hostname,
    ownership: { type: "TXT", name: txtRecordName(d.hostname), value: txtRecordValue(d.verificationToken) },
    routing: target
      ? {
          configured: true,
          record: { type: target.type, name: d.hostname, value: target.value },
          note:
            target.type === "CNAME" && isRootLike
              ? "Some domain providers do not allow a CNAME on a root domain. If yours does not, ask for an ALIAS or ANAME record, or use a “www” address."
              : "Add this record at your domain provider. Some providers want only the part before your main domain in the name field.",
        }
      : {
          configured: false,
          note: "Not configured: the platform's DNS target has not been set yet (STORE_DOMAIN_TARGET), so the address your domain should point to cannot be shown. You can still add the ownership record.",
        },
    sslNote: SSL_NOT_VERIFIED_COPY,
  };
}

export async function getDomainInstructions(db: Db, ctx: TenantContext, domainId: string): Promise<DomainInstructions> {
  authorize(ctx, "storefront.manage");
  return instructionsFor(await loadDomain(db, ctx, domainId));
}

export type VerifyOutcome = "verified" | "not_found" | "mismatch" | "lookup_failed";
export interface VerifyResult {
  domain: StoreDomain;
  outcome: VerifyOutcome;
  message: string;
}

const VERIFY_MESSAGES: Record<VerifyOutcome, string> = {
  verified: "Ownership verified. SSL is issued by the hosting provider; not verified yet.",
  not_found: "We could not find the ownership record yet. DNS changes can take a while to spread.",
  mismatch: "A DigiTechzo verification record exists but its value does not match. Copy the value shown exactly.",
  lookup_failed: "The DNS lookup did not complete, so nothing was changed. Try again shortly.",
};

/** Looks the ownership TXT record up. A timeout or server failure is `lookup_failed` (we do not know). */
async function lookupOwnership(resolver: DnsResolver, d: Pick<StoreDomain, "hostname" | "verificationToken">, timeoutMs?: number): Promise<VerifyOutcome> {
  const expected = txtRecordValue(d.verificationToken);
  try {
    const answer = resolver.resolveTxt(txtRecordName(d.hostname));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limited = timeoutMs
      ? Promise.race([answer, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(Object.assign(new Error("DNS lookup timed out"), { code: "ETIMEOUT" })), timeoutMs)))])
      : answer;
    answer.catch(() => undefined); // a late failure after the timeout must not become an unhandled rejection
    const raw = await limited.finally(() => timer && clearTimeout(timer));
    const records = raw.map((chunks) => chunks.join("").trim());
    return records.length === 0 ? "not_found" : records.includes(expected) ? "verified" : records.some((r) => r.startsWith(VERIFY_VALUE_PREFIX)) ? "mismatch" : "not_found";
  } catch (e) {
    const code = (e as { code?: string })?.code ?? "";
    return DEFINITIVE_MISSING.has(code) ? "not_found" : "lookup_failed";
  }
}

/** What a domain looks like once its record is gone or wrong: never verified, never primary, no certificate claim. */
function downgradePatch(outcome: "not_found" | "mismatch", now: Date): Partial<typeof storeDomains.$inferInsert> {
  return { dnsStatus: outcome === "mismatch" ? "failed" : "pending", sslStatus: "not_started", isPrimary: false, consecutiveFailures: 0, lastError: VERIFY_MESSAGES[outcome], lastCheckedAt: now, updatedAt: now };
}

/**
 * DNS ownership check. Verified ONLY when a TXT record at `_digitechzo-verify.<hostname>` equals this
 * domain's token. A DNS timeout or server failure never changes the stored status (we do not know).
 * A hostname can be verified by one store at a time: if another store already holds it, this stays unverified.
 */
export async function verifyDomain(db: Db, ctx: TenantContext, domainId: string, resolver: DnsResolver = systemDnsResolver): Promise<VerifyResult> {
  authorize(ctx, "domain.manage");
  authorize(ctx, "storefront.manage");
  const d = await loadDomain(db, ctx, domainId);
  if (isExpiredClaim(d)) {
    throw new DomainError("validation", "This domain request expired because ownership was not proven within 14 days. Add the domain again to get a new record.");
  }
  if (!(await verifyLimiter.takeAsync(d.storeId))) {
    throw new DomainError("rate_limited", "Too many DNS checks for this store. Wait a minute and try again.");
  }
  const now = new Date();
  const outcome = await lookupOwnership(resolver, d);
  const messages = VERIFY_MESSAGES;

  let patch: Partial<typeof storeDomains.$inferInsert>;
  if (outcome === "verified") {
    patch = { dnsStatus: "verified", sslStatus: d.sslStatus === "active" || d.sslStatus === "failed" ? d.sslStatus : "unknown", lastError: null, lastCheckedAt: now, lastVerifiedAt: now, consecutiveFailures: 0, updatedAt: now };
  } else if (outcome === "lookup_failed") {
    patch = { lastError: messages.lookup_failed, lastCheckedAt: now, updatedAt: now };
  } else if (d.dnsStatus === "verified" && d.consecutiveFailures + 1 < REVERIFY_FAILURES_TO_DOWNGRADE) {
    // Already verified: one missing record is not enough (same N-strike rule as the background re-check).
    patch = { consecutiveFailures: d.consecutiveFailures + 1, lastError: messages[outcome], lastCheckedAt: now, updatedAt: now };
  } else {
    // Never verified, or missing on several checks in a row: no longer verified (and cannot stay primary).
    patch = downgradePatch(outcome, now);
  }
  const apply = async () =>
    (await db.update(storeDomains).set(patch).where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.id, d.id))).returning())[0];
  let updated: StoreDomain | undefined;
  try {
    updated = await apply();
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // Another store holds this hostname as verified. We just proved THIS store owns it, so the other claim may be stale:
    // re-check it. Only a definitive "record gone / wrong" downgrades it; say nothing about who it was.
    if (outcome === "verified" && (await releaseStaleHolder(db, d, resolver, now))) {
      try {
        updated = await apply();
      } catch (e2) {
        if (!isUniqueViolation(e2)) throw e2;
        throw new DomainError("conflict", "This domain cannot be verified because it is already in use.");
      }
    } else {
      throw new DomainError("conflict", "This domain cannot be verified because it is already in use.");
    }
  }
  if (!updated) throw new DomainError("not_found", "Domain not found.");
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: d.storeId,
    actorType: "user",
    actorId: ctx.userId,
    action: "domain.checked",
    targetType: "store_domain",
    targetId: d.id,
    summary: { hostname: d.hostname, outcome },
  });
  return { domain: updated, outcome, message: messages[outcome] };
}

/** Re-checks the OTHER store's verified claim on this hostname; downgrades it when its own record is gone. True if it was released. */
async function releaseStaleHolder(db: Db, mine: StoreDomain, resolver: DnsResolver, now: Date): Promise<boolean> {
  const [holder] = await db
    .select()
    .from(storeDomains)
    .where(and(eq(storeDomains.hostname, mine.hostname), eq(storeDomains.dnsStatus, "verified"), sql`${storeDomains.id} <> ${mine.id}`))
    .limit(1);
  if (!holder) return true; // released in the meantime: just retry
  const outcome = await lookupOwnership(resolver, holder);
  if (outcome !== "not_found" && outcome !== "mismatch") return false;
  const released = await db
    .update(storeDomains)
    .set(downgradePatch(outcome, now))
    .where(and(eq(storeDomains.id, holder.id), eq(storeDomains.dnsStatus, "verified")))
    .returning({ id: storeDomains.id });
  if (released.length > 0) {
    await recordAudit(db, {
      tenantId: holder.tenantId,
      storeId: holder.storeId,
      actorType: "system",
      action: "domain.verification_lost",
      targetType: "store_domain",
      targetId: holder.id,
      summary: { hostname: holder.hostname, outcome, reason: "another store proved ownership" },
    });
  }
  return true;
}

export interface ReverifySummary {
  checked: number;
  stillVerified: number;
  /** Record missing, but fewer than 3 times in a row: still verified. */
  missing: number;
  downgraded: number;
  lookupFailed: number;
}

/**
 * Background re-check of VERIFIED domains not checked for 24 hours, oldest first, in a bounded batch. A domain is
 * downgraded (no longer verified, no longer primary) only when its record is gone on 3 consecutive checks; a DNS
 * timeout changes nothing but the check time. Callable from the worker tick.
 */
export async function reverifyDueDomains(
  db: Db,
  resolver: DnsResolver = systemDnsResolver,
  opts: { limit?: number; now?: Date; shouldStop?: () => boolean; lookupTimeoutMs?: number } = {},
): Promise<ReverifySummary> {
  const now = opts.now ?? new Date();
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 10), 1), 100);
  const cutoff = new Date(now.getTime() - REVERIFY_EVERY_MS);
  const due = await db
    .select()
    .from(storeDomains)
    .where(and(eq(storeDomains.dnsStatus, "verified"), or(isNull(storeDomains.lastCheckedAt), lt(storeDomains.lastCheckedAt, cutoff))))
    .orderBy(sql`${storeDomains.lastCheckedAt} asc nulls first`, asc(storeDomains.id))
    .limit(limit);
  // Each lookup is capped so one hung resolver cannot overshoot the tick's time budget by much (500 ms .. 5 s).
  const lookupTimeoutMs = Math.min(Math.max(Math.trunc(opts.lookupTimeoutMs ?? 4000), 500), 5000);
  const summary: ReverifySummary = { checked: 0, stillVerified: 0, missing: 0, downgraded: 0, lookupFailed: 0 };
  for (const d of due) {
    if (opts.shouldStop?.()) break;
    const outcome = await lookupOwnership(resolver, d, lookupTimeoutMs);
    summary.checked += 1;
    const only = and(eq(storeDomains.id, d.id), eq(storeDomains.dnsStatus, "verified"));
    if (outcome === "verified") {
      summary.stillVerified += 1;
      await db.update(storeDomains).set({ lastCheckedAt: now, lastVerifiedAt: now, consecutiveFailures: 0, lastError: null, updatedAt: now }).where(only);
    } else if (outcome === "lookup_failed") {
      summary.lookupFailed += 1;
      await db.update(storeDomains).set({ lastCheckedAt: now, updatedAt: now }).where(only);
    } else if (d.consecutiveFailures + 1 >= REVERIFY_FAILURES_TO_DOWNGRADE) {
      summary.downgraded += 1;
      await db.update(storeDomains).set(downgradePatch(outcome, now)).where(only);
      await recordAudit(db, {
        tenantId: d.tenantId,
        storeId: d.storeId,
        actorType: "system",
        action: "domain.verification_lost",
        targetType: "store_domain",
        targetId: d.id,
        summary: { hostname: d.hostname, outcome },
      });
    } else {
      summary.missing += 1;
      await db.update(storeDomains).set({ lastCheckedAt: now, consecutiveFailures: d.consecutiveFailures + 1, lastError: VERIFY_MESSAGES[outcome], updatedAt: now }).where(only);
    }
  }
  return summary;
}

/* ------------------------------------------------- public host resolution */

export type HostResolution =
  | { kind: "serve"; store: Store; hostname: string }
  /** `origin` has no trailing slash and no path; the caller appends the request path and query. */
  | { kind: "redirect"; origin: string };

/**
 * The custom domain that may be the store's CANONICAL address: primary, DNS verified AND certificate active.
 * Until SSL is confirmed the platform address stays canonical (we never point search engines or redirects at an
 * address whose certificate we cannot vouch for). A verified domain is still served when requested directly.
 */
export async function getPrimaryCustomHost(db: Db, tenantId: string, storeId: string): Promise<string | null> {
  const [row] = await db
    .select({ hostname: storeDomains.hostname })
    .from(storeDomains)
    .where(
      and(
        eq(storeDomains.tenantId, tenantId),
        eq(storeDomains.storeId, storeId),
        eq(storeDomains.isPrimary, true),
        eq(storeDomains.dnsStatus, "verified"),
        eq(storeDomains.sslStatus, "active"),
      ),
    )
    .limit(1);
  return row?.hostname ?? null;
}

async function verifiedStoreByHost(db: Db, hostname: string): Promise<{ store: Store; sslActive: boolean } | null> {
  const [row] = await db
    .select({ store: stores, ssl: storeDomains.sslStatus })
    .from(storeDomains)
    .innerJoin(stores, and(eq(stores.tenantId, storeDomains.tenantId), eq(stores.id, storeDomains.storeId)))
    .innerJoin(tenants, eq(tenants.id, stores.tenantId))
    .where(and(eq(storeDomains.hostname, hostname), eq(storeDomains.dnsStatus, "verified"), eq(stores.mode, "native"), eq(tenants.status, "active")))
    .limit(1);
  return row ? { store: row.store, sslActive: row.ssl === "active" } : null;
}

/**
 * Maps a request Host to a store. Only domains whose DNS is VERIFIED resolve (SSL is not required to serve,
 * but the merchant UI never calls such a domain live). If the store has a different primary domain whose
 * certificate is ACTIVE, other hostnames (including the www / non-www sibling of a verified domain) redirect to it;
 * until then the platform address stays canonical and a verified domain is simply served.
 * Identity comes from the stored hostname only, never from the request body.
 */
export async function resolvePublicHost(db: Db, hostname: string): Promise<HostResolution | null> {
  const host = normalizeRequestHost(hostname);
  if (!host) return null;
  const direct = await verifiedStoreByHost(db, host);
  const sibling = wwwSibling(host);
  const viaSibling = !direct;
  const found = direct ?? (await verifiedStoreByHost(db, sibling));
  if (!found) return null;
  const store = found.store;
  const primary = await getPrimaryCustomHost(db, store.tenantId, store.id);
  if (primary && primary !== host) return { kind: "redirect", origin: `https://${primary}` };
  // An unregistered www / non-www variant of a verified domain goes to that domain (or the platform address while its certificate is unconfirmed).
  if (viaSibling) {
    if (found.sslActive) return { kind: "redirect", origin: `https://${sibling}` };
    const platform = await canonicalOriginForStore(db, store);
    return platform ? { kind: "redirect", origin: platform } : null;
  }
  return { kind: "serve", store, hostname: host };
}

/** Public origin (no trailing slash) used for canonical URLs and the sitemap: primary verified domain with an active certificate, else the platform address. */
export async function canonicalOriginForStore(db: Db, store: Store): Promise<string | null> {
  const primary = await getPrimaryCustomHost(db, store.tenantId, store.id);
  if (primary) return `https://${primary}`;
  const slug = store.slug ?? "";
  const origin = storeOrigin(slug, process.env.STORE_ROOT_DOMAIN ?? "");
  if (origin) return origin;
  const app = getAppUrl();
  return app ? `${app}/s/${slug}` : null;
}
