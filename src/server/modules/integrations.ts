import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { apiKeys, integrations, stores, type Integration, type Store } from "@/server/db/schema";
import { randomToken, sha256 } from "@/server/security/crypto";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { assertTransition, integrationTransitions } from "./state-machines";
import { getStore } from "./stores";
import { visibleText, zodFieldErrors } from "./validation";
import { parseSiteUrl, withScheme } from "./website-url";

/** Honest availability list (UI spec §6.3: display only integrations actually available). */
export const platformCatalog = [
  {
    key: "custom",
    name: "Custom website",
    description: "Any stack — React, Next.js, Laravel, PHP, Node.js. Send events from your server with an API key.",
    available: true,
  },
  {
    key: "woocommerce",
    name: "WooCommerce",
    description: "Connect with read-only REST API keys: import products, categories and recent orders; signed webhooks keep orders and products up to date.",
    available: true,
  },
  {
    key: "shopify",
    name: "Shopify",
    description: "Official app with OAuth and webhooks.",
    available: false,
  },
] as const;

export const SECRET_PREFIX = "dtz_sk_";

const websiteUrl = z
  .string()
  .trim()
  .max(2048)
  .transform(withScheme)
  .refine((value) => parseSiteUrl(value) !== null, { message: "Enter the full website address, e.g. https://example.com", abort: true })
  .refine((value) => {
    const u = parseSiteUrl(value);
    if (!u) return false;
    if (u.protocol === "https:") return true;
    // Plain http only for local development, never in production.
    return (
      process.env.NODE_ENV !== "production" &&
      u.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(u.hostname)
    );
  }, "The website must use https://");

export const connectCustomStoreSchema = z.object({
  name: visibleText(2, 80, "Store name must be at least 2 characters."),
  websiteUrl,
});
export type ConnectCustomStoreInput = z.input<typeof connectCustomStoreSchema>;

export interface IssuedCredentials {
  store: Store;
  integration: Integration;
  /** Shown to the merchant exactly once; only its hash is stored. */
  secret: string;
}

function newSecret() {
  const secret = `${SECRET_PREFIX}${randomToken(32)}`;
  return { secret, hash: sha256(secret), prefix: secret.slice(0, SECRET_PREFIX.length + 6) };
}

/** FR-ONB-03 (custom website path): create connected store + integration + server API key. */
export async function connectCustomStore(
  db: Db,
  ctx: TenantContext,
  input: ConnectCustomStoreInput,
): Promise<IssuedCredentials> {
  authorize(ctx, "store.create");
  authorize(ctx, "integration.manage");
  const parsed = connectCustomStoreSchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  }
  const { secret, hash, prefix } = newSecret();

  return db.transaction(async (tx) => {
    const [store] = await tx
      .insert(stores)
      .values({
        tenantId: ctx.tenantId,
        name: parsed.data.name,
        mode: "connected",
        platform: "custom",
        status: "pending_connection",
        websiteUrl: new URL(parsed.data.websiteUrl).origin,
      })
      .returning();
    const [integration] = await tx
      .insert(integrations)
      .values({
        tenantId: ctx.tenantId,
        storeId: store!.id,
        provider: "custom",
        status: "authorization_pending",
        publicSiteId: `site_${randomToken(12)}`,
        capabilities: ["server_events"],
      })
      .returning();
    await tx.insert(apiKeys).values({
      tenantId: ctx.tenantId,
      storeId: store!.id,
      integrationId: integration!.id,
      prefix,
      secretHash: hash,
      label: "Server key",
      createdByUserId: ctx.userId,
    });
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId: store!.id,
      actorType: "user",
      actorId: ctx.userId,
      action: "integration.created",
      targetType: "integration",
      targetId: integration!.id,
      summary: { provider: "custom", keyPrefix: prefix },
      isSensitive: true,
    });
    return { store: store!, integration: integration!, secret };
  });
}

export async function getStoreIntegration(db: Db, ctx: TenantContext, storeId: string): Promise<Integration | null> {
  authorize(ctx, "integration.read");
  await getStore(db, ctx, storeId);
  const [row] = await db
    .select()
    .from(integrations)
    .where(and(eq(integrations.tenantId, ctx.tenantId), eq(integrations.storeId, storeId)))
    .orderBy(desc(integrations.createdAt))
    .limit(1);
  return row ?? null;
}

export interface ApiKeySummary {
  id: string;
  prefix: string;
  label: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}

export async function listActiveKeys(db: Db, ctx: TenantContext, storeId: string): Promise<ApiKeySummary[]> {
  authorize(ctx, "integration.read");
  await getStore(db, ctx, storeId);
  return db
    .select({
      id: apiKeys.id,
      prefix: apiKeys.prefix,
      label: apiKeys.label,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
    })
    .from(apiKeys)
    .where(and(eq(apiKeys.tenantId, ctx.tenantId), eq(apiKeys.storeId, storeId), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt));
}

/** Server API keys belong to the custom-website path only; platform connectors manage their own credentials. */
function assertCustomProvider(integration: Integration) {
  if (integration.provider !== "custom") {
    throw new DomainError("validation", "This store uses a platform connector. Manage it on its connection page.");
  }
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Locks the integration row for the rest of the transaction and returns its CURRENT state.
 * All key-changing operations go through this, so rotate / disconnect / reconnect serialize
 * instead of racing (e.g. two rotations leaving two active keys).
 */
async function lockIntegration(tx: Tx, tenantId: string, integrationId: string): Promise<Integration> {
  const [row] = await tx
    .select()
    .from(integrations)
    .where(and(eq(integrations.tenantId, tenantId), eq(integrations.id, integrationId)))
    .for("update");
  if (!row) throw new DomainError("not_found", "This store has no integration.");
  return row;
}

async function revokeActiveKeys(tx: Tx, tenantId: string, integrationId: string, now: Date) {
  await tx
    .update(apiKeys)
    .set({ revokedAt: now })
    .where(and(eq(apiKeys.tenantId, tenantId), eq(apiKeys.integrationId, integrationId), isNull(apiKeys.revokedAt)));
}

/** Revokes every active key of the store's integration and issues one new key. */
export async function rotateServerKey(
  db: Db,
  ctx: TenantContext,
  storeId: string,
): Promise<{ secret: string; prefix: string }> {
  authorize(ctx, "integration.manage");
  const found = await getStoreIntegration(db, ctx, storeId);
  if (!found) throw new DomainError("not_found", "This store has no integration.");
  assertCustomProvider(found);
  const { secret, hash, prefix } = newSecret();
  await db.transaction(async (tx) => {
    const integration = await lockIntegration(tx, ctx.tenantId, found.id);
    if (integration.status === "disconnected") {
      throw new DomainError("validation", "Reconnect the integration before issuing a new key.");
    }
    await revokeActiveKeys(tx, ctx.tenantId, integration.id, new Date());
    await tx.insert(apiKeys).values({
      tenantId: ctx.tenantId,
      storeId,
      integrationId: integration.id,
      prefix,
      secretHash: hash,
      label: "Server key",
      createdByUserId: ctx.userId,
    });
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: "api_key.rotated",
      targetType: "integration",
      targetId: integration.id,
      summary: { keyPrefix: prefix },
      isSensitive: true,
    });
  });
  return { secret, prefix };
}

/**
 * Disconnect: revoke keys and stop accepting events. Stored data is retained
 * (retention/deletion choices are a later backlog item: BL-INT-09).
 */
export async function disconnectIntegration(db: Db, ctx: TenantContext, storeId: string): Promise<Integration> {
  authorize(ctx, "integration.manage");
  const found = await getStoreIntegration(db, ctx, storeId);
  if (!found) throw new DomainError("not_found", "This store has no integration.");
  assertCustomProvider(found);
  return db.transaction(async (tx) => {
    const integration = await lockIntegration(tx, ctx.tenantId, found.id);
    assertTransition(integrationTransitions, integration.status, "disconnected", "Integration");
    const now = new Date();
    await revokeActiveKeys(tx, ctx.tenantId, integration.id, now);
    const [updated] = await tx
      .update(integrations)
      .set({ status: "disconnected", disconnectedAt: now, connectedAt: null, updatedAt: now })
      .where(and(eq(integrations.tenantId, ctx.tenantId), eq(integrations.id, integration.id)))
      .returning();
    await tx
      .update(stores)
      .set({ status: "pending_connection", updatedAt: now })
      .where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, storeId), eq(stores.status, "active")));
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: "integration.disconnected",
      targetType: "integration",
      targetId: integration.id,
      isSensitive: true,
    });
    return updated!;
  });
}

/** Reconnect after a disconnect: issues a fresh key and waits for the next verified event. */
export async function reconnectIntegration(
  db: Db,
  ctx: TenantContext,
  storeId: string,
): Promise<{ secret: string; prefix: string }> {
  authorize(ctx, "integration.manage");
  const found = await getStoreIntegration(db, ctx, storeId);
  if (!found) throw new DomainError("not_found", "This store has no integration.");
  assertCustomProvider(found);
  const { secret, hash, prefix } = newSecret();
  await db.transaction(async (tx) => {
    const integration = await lockIntegration(tx, ctx.tenantId, found.id);
    assertTransition(integrationTransitions, integration.status, "authorization_pending", "Integration");
    const now = new Date();
    // Defensive: no key issued before the disconnect may become valid again.
    await revokeActiveKeys(tx, ctx.tenantId, integration.id, now);
    await tx
      .update(integrations)
      .set({ status: "authorization_pending", disconnectedAt: null, lastErrorSummary: null, updatedAt: now })
      .where(and(eq(integrations.tenantId, ctx.tenantId), eq(integrations.id, integration.id)));
    await tx.insert(apiKeys).values({
      tenantId: ctx.tenantId,
      storeId,
      integrationId: integration.id,
      prefix,
      secretHash: hash,
      label: "Server key",
      createdByUserId: ctx.userId,
    });
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: "integration.reconnect_started",
      targetType: "integration",
      targetId: integration.id,
      summary: { keyPrefix: prefix },
      isSensitive: true,
    });
  });
  return { secret, prefix };
}
