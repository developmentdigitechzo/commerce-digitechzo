/**
 * Custom domains for native storefronts (Growth Studio phase A).
 *
 * Truthfulness rules:
 * - A domain's ownership is verified ONLY when the DNS TXT record contains this domain's own token.
 * - SSL cannot be proven from here. `ssl_status` is never set to `active` by this module; the copy says
 *   "SSL is issued by the hosting provider; not verified yet". `domainHealth` calls a domain "Live" only
 *   when DNS is verified AND SSL is active.
 * - The DNS routing target comes from STORE_DOMAIN_TARGET (never hardcoded). If it is missing we say so.
 * - Tenant/store identity is derived server-side. Another tenant's domain id reads as `not_found`; a hostname
 *   already used by anyone else is a generic `conflict` that names nothing about the other account.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { Resolver } from "node:dns/promises";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { stores, storeDomains, tenants, type Store, type StoreDomain } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { RateLimiter } from "@/server/security/rate-limit";
import { randomToken } from "@/server/security/crypto";
import { getAppUrl } from "@/lib/app-url";
import { hostOfUrl, validateHostname, wwwSibling } from "@/lib/hostname";
import { SSL_NOT_VERIFIED_COPY } from "@/lib/domain-health";
import { storeOrigin } from "@/lib/storefront-routing";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { getStore } from "./stores";

/** Technical safety bound on rows per store (not a plan limit). */
export const MAX_DOMAINS_PER_STORE = 10;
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

export const txtRecordName = (hostname: string) => `${VERIFY_TXT_PREFIX}.${hostname}`;
export const txtRecordValue = (token: string) => `${VERIFY_VALUE_PREFIX}${token}`;

/* -------------------------------------------------------------- merchant API */

export async function addCustomDomain(db: Db, ctx: TenantContext, storeId: string, input: string): Promise<StoreDomain> {
  authorize(ctx, "domain.manage");
  const store = await nativeStore(db, ctx, storeId);
  const check = validateHostname(input, hostnameRules());
  if (!check.ok) throw new DomainError("validation", check.error, { hostname: check.error });

  const existing = await db
    .select({ id: storeDomains.id, tenantId: storeDomains.tenantId, storeId: storeDomains.storeId })
    .from(storeDomains)
    .where(eq(storeDomains.hostname, check.hostname))
    .limit(1);
  if (existing[0]) {
    // Same store: say so. Anyone else's: a generic conflict that reveals nothing about who holds it.
    if (existing[0].tenantId === ctx.tenantId && existing[0].storeId === store.id) {
      throw new DomainError("conflict", "This domain is already on your list.", { hostname: "This domain is already on your list." });
    }
    throw new DomainError("conflict", "This domain cannot be added because it is already in use.", { hostname: "This domain is already in use." });
  }
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(storeDomains)
    .where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.storeId, store.id)));
  if (n >= MAX_DOMAINS_PER_STORE) throw new DomainError("limit_reached", `A store can have at most ${MAX_DOMAINS_PER_STORE} custom domains. Remove one first.`);

  const [row] = await db
    .insert(storeDomains)
    .values({ tenantId: ctx.tenantId, storeId: store.id, hostname: check.hostname, kind: "custom", verificationToken: randomToken(16) })
    .onConflictDoNothing({ target: storeDomains.hostname })
    .returning();
  if (!row) throw new DomainError("conflict", "This domain cannot be added because it is already in use.", { hostname: "This domain is already in use." });
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: store.id,
    actorType: "user",
    actorId: ctx.userId,
    action: "domain.added",
    targetType: "store_domain",
    targetId: row.id,
    summary: { hostname: row.hostname },
  });
  return row;
}

export interface DomainListing {
  store: Store;
  /** Address every store has; derived from the slug, always available. */
  platformHost: string | null;
  /** True when no verified custom domain is primary (the platform address is the canonical one). */
  platformIsPrimary: boolean;
  domains: StoreDomain[];
}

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
  return { store, platformHost: platformHostOf(store.slug), platformIsPrimary: !domains.some((d) => d.isPrimary && d.dnsStatus === "verified"), domains };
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
  await db.transaction(async (tx) => {
    await tx
      .update(storeDomains)
      .set({ isPrimary: false, updatedAt: new Date() })
      .where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.storeId, store.id), eq(storeDomains.isPrimary, true)));
    if (target) {
      await tx
        .update(storeDomains)
        .set({ isPrimary: true, updatedAt: new Date() })
        .where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.id, target.id), eq(storeDomains.dnsStatus, "verified")));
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
  const isRootLike = d.hostname.split(".").length === 2;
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

/**
 * DNS ownership check. Verified ONLY when a TXT record at `_digitechzo-verify.<hostname>` equals this
 * domain's token. A DNS timeout or server failure never changes the stored status (we do not know).
 */
export async function verifyDomain(db: Db, ctx: TenantContext, domainId: string, resolver: DnsResolver = systemDnsResolver): Promise<VerifyResult> {
  authorize(ctx, "domain.manage");
  authorize(ctx, "storefront.manage");
  const d = await loadDomain(db, ctx, domainId);
  if (!(await verifyLimiter.takeAsync(d.storeId))) {
    throw new DomainError("rate_limited", "Too many DNS checks for this store. Wait a minute and try again.");
  }
  const now = new Date();
  const expected = txtRecordValue(d.verificationToken);

  let outcome: VerifyOutcome;
  let records: string[] = [];
  try {
    records = (await resolver.resolveTxt(txtRecordName(d.hostname))).map((chunks) => chunks.join("").trim());
    outcome = records.length === 0 ? "not_found" : records.includes(expected) ? "verified" : records.some((r) => r.startsWith(VERIFY_VALUE_PREFIX)) ? "mismatch" : "not_found";
  } catch (e) {
    const code = (e as { code?: string })?.code ?? "";
    outcome = DEFINITIVE_MISSING.has(code) ? "not_found" : "lookup_failed";
  }

  const messages: Record<VerifyOutcome, string> = {
    verified: "Ownership verified. SSL is issued by the hosting provider; not verified yet.",
    not_found: "We could not find the ownership record yet. DNS changes can take a while to spread.",
    mismatch: "A DigiTechzo verification record exists but its value does not match. Copy the value shown exactly.",
    lookup_failed: "The DNS lookup did not complete, so nothing was changed. Try again shortly.",
  };

  let patch: Partial<typeof storeDomains.$inferInsert>;
  if (outcome === "verified") {
    patch = { dnsStatus: "verified", sslStatus: d.sslStatus === "active" || d.sslStatus === "failed" ? d.sslStatus : "unknown", lastError: null, lastCheckedAt: now, updatedAt: now };
  } else if (outcome === "lookup_failed") {
    patch = { lastError: messages.lookup_failed, lastCheckedAt: now, updatedAt: now };
  } else {
    // A previously verified domain whose record is gone or wrong is no longer verified (and cannot stay primary).
    patch = { dnsStatus: outcome === "mismatch" ? "failed" : "pending", sslStatus: "not_started", isPrimary: false, lastError: messages[outcome], lastCheckedAt: now, updatedAt: now };
  }
  const [updated] = await db
    .update(storeDomains)
    .set(patch)
    .where(and(eq(storeDomains.tenantId, ctx.tenantId), eq(storeDomains.id, d.id)))
    .returning();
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

/* ------------------------------------------------- public host resolution */

export type HostResolution =
  | { kind: "serve"; store: Store; hostname: string }
  /** `origin` has no trailing slash and no path; the caller appends the request path and query. */
  | { kind: "redirect"; origin: string };

/** Primary VERIFIED custom domain of a store, if any. */
export async function getPrimaryCustomHost(db: Db, tenantId: string, storeId: string): Promise<string | null> {
  const [row] = await db
    .select({ hostname: storeDomains.hostname })
    .from(storeDomains)
    .where(and(eq(storeDomains.tenantId, tenantId), eq(storeDomains.storeId, storeId), eq(storeDomains.isPrimary, true), eq(storeDomains.dnsStatus, "verified")))
    .limit(1);
  return row?.hostname ?? null;
}

async function verifiedStoreByHost(db: Db, hostname: string): Promise<Store | null> {
  const [row] = await db
    .select({ store: stores })
    .from(storeDomains)
    .innerJoin(stores, and(eq(stores.tenantId, storeDomains.tenantId), eq(stores.id, storeDomains.storeId)))
    .innerJoin(tenants, eq(tenants.id, stores.tenantId))
    .where(and(eq(storeDomains.hostname, hostname), eq(storeDomains.dnsStatus, "verified"), eq(stores.mode, "native"), eq(tenants.status, "active")))
    .limit(1);
  return row?.store ?? null;
}

/**
 * Maps a request Host to a store. Only domains whose DNS is VERIFIED resolve (SSL is not required to serve,
 * but the merchant UI never calls such a domain live). If the store has a different verified primary domain,
 * other hostnames (including the www / non-www sibling of a verified domain) redirect to it.
 * Identity comes from the stored hostname only, never from the request body.
 */
export async function resolvePublicHost(db: Db, hostname: string): Promise<HostResolution | null> {
  const host = hostname.trim().toLowerCase();
  if (!host) return null;
  let store = await verifiedStoreByHost(db, host);
  const sibling = wwwSibling(host);
  const viaSibling = !store;
  if (!store) store = await verifiedStoreByHost(db, sibling);
  if (!store) return null;
  const primary = await getPrimaryCustomHost(db, store.tenantId, store.id);
  if (primary && primary !== host) return { kind: "redirect", origin: `https://${primary}` };
  // An unregistered www / non-www variant of a verified domain goes to that domain.
  if (viaSibling) return { kind: "redirect", origin: `https://${sibling}` };
  return { kind: "serve", store, hostname: host };
}

/** Public origin (no trailing slash) used for canonical URLs and the sitemap: verified primary domain, else the platform address. */
export async function canonicalOriginForStore(db: Db, store: Store): Promise<string | null> {
  const primary = await getPrimaryCustomHost(db, store.tenantId, store.id);
  if (primary) return `https://${primary}`;
  const slug = store.slug ?? "";
  const origin = storeOrigin(slug, process.env.STORE_ROOT_DOMAIN ?? "");
  if (origin) return origin;
  const app = getAppUrl();
  return app ? `${app}/s/${slug}` : null;
}
