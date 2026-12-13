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
import { zodFieldErrors } from "./validation";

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
    description: "WordPress plugin with secure connect, webhooks and cart tracking.",
    available: false,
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
  .pipe(z.url({ message: "Enter the full website address, e.g. https://example.com" }))
  .refine((value) => {
    const u = new URL(value);
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname);
  }, "The website must use https://");

export const connectCustomStoreSchema = z.object({
  name: z.string().trim().min(2, "Store name must be at least 2 characters.").max(80),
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

/** Revokes every active key of the store's integration and issues one new key. */
export async function rotateServerKey(
  db: Db,
  ctx: TenantContext,
  storeId: string,
): Promise<{ secret: string; prefix: string }> {
  authorize(ctx, "integration.manage");
  const integration = await getStoreIntegration(db, ctx, storeId);
  if (!integration) throw new DomainError("not_found", "This store has no integration.");
  if (integration.status === "disconnected") {
    throw new DomainError("validation", "Reconnect the integration before issuing a new key.");
  }
  const { secret, hash, prefix } = newSecret();
  await db.transaction(async (tx) => {
    await tx
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(apiKeys.tenantId, ctx.tenantId),
          eq(apiKeys.integrationId, integration.id),
          isNull(apiKeys.revokedAt),
        ),
      );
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
  const integration = await getStoreIntegration(db, ctx, storeId);
  if (!integration) throw new DomainError("not_found", "This store has no integration.");
  assertTransition(integrationTransitions, integration.status, "disconnected", "Integration");
  return db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .update(apiKeys)
      .set({ revokedAt: now })
      .where(
        and(
          eq(apiKeys.tenantId, ctx.tenantId),
          eq(apiKeys.integrationId, integration.id),
          isNull(apiKeys.revokedAt),
        ),
      );
    const [updated] = await tx
      .update(integrations)
      .set({ status: "disconnected", disconnectedAt: now, updatedAt: now })
      .where(
        and(
          eq(integrations.tenantId, ctx.tenantId),
          eq(integrations.id, integration.id),
          eq(integrations.status, integration.status),
        ),
      )
      .returning();
    if (!updated) throw new DomainError("conflict", "The integration changed. Refresh and try again.");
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
    return updated;
  });
}

/** Reconnect after a disconnect: issues a fresh key and waits for the next verified event. */
export async function reconnectIntegration(
  db: Db,
  ctx: TenantContext,
  storeId: string,
): Promise<{ secret: string; prefix: string }> {
  authorize(ctx, "integration.manage");
  const integration = await getStoreIntegration(db, ctx, storeId);
  if (!integration) throw new DomainError("not_found", "This store has no integration.");
  assertTransition(integrationTransitions, integration.status, "authorization_pending", "Integration");
  const { secret, hash, prefix } = newSecret();
  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(integrations)
      .set({ status: "authorization_pending", disconnectedAt: null, lastErrorSummary: null, updatedAt: new Date() })
      .where(
        and(
          eq(integrations.tenantId, ctx.tenantId),
          eq(integrations.id, integration.id),
          eq(integrations.status, integration.status),
        ),
      )
      .returning({ id: integrations.id });
    if (!updated) throw new DomainError("conflict", "The integration changed. Refresh and try again.");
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
