/**
 * Connect Existing Store: WooCommerce (BL-INT-05, BL-INT-06 server side, BL-INT-07 initial import + webhooks).
 *
 * Flow and truthfulness rules:
 *  1. connectWooStore: creates the connected store, the integration (status "validating" = keys saved, not yet
 *     tested), encrypted credentials and a webhook secret (returned ONCE). Nothing says "Connected" yet.
 *  2. testWooConnection: a real read-only call to the merchant's store. Only a success moves the integration to
 *     "connected" (and the store to "active"); a failure moves it to "attention_required" with a plain reason.
 *  3. startWooImport / runImportStep: resumable job in the `operations` queue (kind "woocommerce.import").
 *     Each step does a bounded number of page requests, persists progress after every page and re-queues
 *     itself. Final states: completed | partially_completed | failed | needs_attention | cancelled.
 *  4. ingestWooWebhook: signed deliveries (HMAC-SHA256 of the raw body) update the read-only mirror and feed
 *     order events into the shared event intake. Tenant/store come ONLY from the URL token + stored secret.
 *  5. disconnectWooStore: stops jobs, deletes stored credentials, refuses webhooks; imported mirror data is
 *     kept read-only (ADR-CON-2).
 *
 * Secrets: decrypted only inside this module, immediately before use; never returned, logged or audited.
 */
import { and, desc, eq, inArray, lt, lte, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import {
  connectorCategories,
  connectorConnections,
  connectorOrders,
  connectorProducts,
  connectorWebhookDeliveries,
  events,
  integrationCredentials,
  integrations,
  operations,
  stores,
  tenants,
  type ConnectorConnection,
  type CredentialKind,
  type Integration,
  type IntegrationStatus,
  type Operation,
  type OperationStatus,
  type Store,
} from "@/server/db/schema";
import { ConnectorHttpError, insecureTestHostFromEnv, type SafeHttpOptions } from "@/server/connectors/safe-http";
import type { ConnectionTestResult, ConnectorCredentials, ImportPhase, StoreConnector } from "@/server/connectors/types";
import { normalizeSiteUrl, WooApiError, wooConnector } from "@/server/connectors/woocommerce/client";
import {
  mapCategory,
  mapOrder,
  mapProduct,
  orderEventName,
  type MappedCategory,
  type MappedOrder,
  type MappedProduct,
} from "@/server/connectors/woocommerce/mapping";
import { verifyWooSignature } from "@/server/connectors/woocommerce/signature";
import { decryptSecret, encryptSecret, lastFour } from "@/server/security/secret-box";
import { newTraceId, randomToken, sha256 } from "@/server/security/crypto";
import { safeErrorSummary } from "@/server/logging";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { applyAutomationsForEventSafely } from "./automation-intake";
import { DomainError } from "./errors";
import { assertTransition, canTransition, integrationTransitions, operationTransitions } from "./state-machines";
import { getStore } from "./stores";
import { bumpCounter } from "./usage";
import { visibleText, zodFieldErrors } from "./validation";
import { parseSiteUrl, withScheme } from "./website-url";

export const WOO_IMPORT_KIND = "woocommerce.import";
export const PROVIDER = "woocommerce" as const;
export const MAX_WEBHOOK_BYTES = 512 * 1024;

/** Bounds of one import (documented in docs/DECISIONS.md ADR-CON-3). */
export const IMPORT_LIMITS = {
  maxPages: { categories: 20, products: 40, orders: 10 },
  maxVariationPagesPerProduct: 3,
  maxVariationQueue: 2000,
  recentOrderDays: 30,
  maxErrors: 20,
  defaultRequestsPerStep: 6,
  leaseMs: 120_000,
  maxConsecutiveFailures: 5,
  retryBaseMs: 30_000,
} as const;

export interface ConnectorDeps {
  connector?: StoreConnector;
  http?: SafeHttpOptions;
  now?: () => Date;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function httpOpts(deps?: ConnectorDeps): SafeHttpOptions {
  return { insecureTestHost: insecureTestHostFromEnv(), ...(deps?.http ?? {}) };
}
const clock = (deps?: ConnectorDeps) => (deps?.now ? deps.now() : new Date());
const aad = (tenantId: string, storeId: string, kind: CredentialKind) => `${tenantId}:${storeId}:${kind}`;

/* ------------------------------------------------------------------ input validation */

const siteUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .transform(withScheme)
  .refine((v) => parseSiteUrl(v) !== null, { message: "Enter your store's full address, e.g. https://shop.example.com", abort: true })
  .refine((v) => {
    const u = parseSiteUrl(v);
    if (!u) return false;
    if (u.username || u.password) return false;
    if (u.protocol === "https:") return true;
    const exempt = insecureTestHostFromEnv();
    return !!exempt && u.protocol === "http:" && `${u.hostname}:${u.port}` === exempt;
  }, "The store address must start with https:// (WooCommerce keys must never travel over plain http).");

const consumerKey = z
  .string()
  .trim()
  .regex(/^ck_[A-Za-z0-9]{20,80}$/, "Paste the Consumer key from WooCommerce (it starts with ck_).");
const consumerSecret = z
  .string()
  .trim()
  .regex(/^cs_[A-Za-z0-9]{20,80}$/, "Paste the Consumer secret from WooCommerce (it starts with cs_).");

export const connectWooSchema = z.object({
  name: visibleText(2, 80, "Store name must be at least 2 characters."),
  siteUrl: siteUrlSchema,
  consumerKey,
  consumerSecret,
});
export type ConnectWooInput = z.input<typeof connectWooSchema>;

export const wooCredentialsSchema = z.object({
  siteUrl: siteUrlSchema.optional(),
  consumerKey,
  consumerSecret,
});

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  return parsed.data;
}

/* ------------------------------------------------------------------ internal helpers */

async function wooIntegrationFor(db: Db | Tx, tenantId: string, storeId: string, lock = false): Promise<Integration> {
  const q = db
    .select()
    .from(integrations)
    .where(and(eq(integrations.tenantId, tenantId), eq(integrations.storeId, storeId), eq(integrations.provider, PROVIDER)));
  const [row] = lock ? await q.for("update") : await q;
  if (!row) throw new DomainError("not_found", "This store has no WooCommerce connection.");
  return row;
}

async function upsertCredential(
  tx: Tx,
  ids: { tenantId: string; storeId: string; integrationId: string },
  kind: CredentialKind,
  plaintext: string,
  hint: string,
  userId: string | null,
  now: Date,
) {
  const ciphertext = encryptSecret(plaintext, aad(ids.tenantId, ids.storeId, kind));
  await tx
    .insert(integrationCredentials)
    .values({ ...ids, kind, ciphertext, hint, createdByUserId: userId, createdAt: now, rotatedAt: now })
    .onConflictDoUpdate({
      target: [integrationCredentials.tenantId, integrationCredentials.storeId, integrationCredentials.kind],
      set: { ciphertext, hint, createdByUserId: userId, rotatedAt: now, integrationId: ids.integrationId },
    });
}

interface LoadedRest {
  creds: ConnectorCredentials;
  /** Identifies exactly which saved keys were used (detects a rotation during a test). */
  version: string;
}

async function loadRestCredentials(db: Db | Tx, tenantId: string, storeId: string): Promise<LoadedRest | null> {
  const [row] = await db
    .select({ ciphertext: integrationCredentials.ciphertext, rotatedAt: integrationCredentials.rotatedAt, id: integrationCredentials.id })
    .from(integrationCredentials)
    .where(and(eq(integrationCredentials.tenantId, tenantId), eq(integrationCredentials.storeId, storeId), eq(integrationCredentials.kind, "woocommerce_rest")))
    .limit(1);
  if (!row) return null;
  const [conn] = await db
    .select({ siteUrl: connectorConnections.siteUrl })
    .from(connectorConnections)
    .where(and(eq(connectorConnections.tenantId, tenantId), eq(connectorConnections.storeId, storeId)))
    .limit(1);
  if (!conn) return null;
  const parsed = JSON.parse(decryptSecret(row.ciphertext, aad(tenantId, storeId, "woocommerce_rest"))) as { key: string; secret: string };
  return { creds: { siteUrl: conn.siteUrl, consumerKey: parsed.key, consumerSecret: parsed.secret }, version: `${row.id}:${row.rotatedAt.getTime()}` };
}

function newWebhookSecret(): string {
  return `whsec_${randomToken(32)}`;
}

async function setIntegrationStatus(tx: Tx, integration: Integration, to: IntegrationStatus, now: Date, extra: Partial<Integration> = {}) {
  if (integration.status !== to) assertTransition(integrationTransitions, integration.status, to, "Integration");
  await tx
    .update(integrations)
    .set({ status: to, updatedAt: now, ...extra })
    .where(and(eq(integrations.tenantId, integration.tenantId), eq(integrations.id, integration.id)));
}

const ACTIVE_IMPORT: OperationStatus[] = ["queued", "in_progress"];

async function cancelActiveImports(tx: Tx, tenantId: string, storeId: string, reason: string, now: Date): Promise<number> {
  const rows = await tx
    .update(operations)
    .set({ status: "cancelled", errorSummary: reason, lockedUntil: null, finishedAt: now, updatedAt: now })
    .where(
      and(
        eq(operations.tenantId, tenantId),
        eq(operations.storeId, storeId),
        eq(operations.kind, WOO_IMPORT_KIND),
        inArray(operations.status, ACTIVE_IMPORT),
      ),
    )
    .returning({ id: operations.id });
  return rows.length;
}

/* ------------------------------------------------------------------ connect / credentials */

export interface WooConnectResult {
  store: Store;
  integration: Integration;
  /** Shown to the merchant exactly once (to paste into WooCommerce webhook settings). */
  webhookSecret: string;
}

export async function connectWooStore(db: Db, ctx: TenantContext, input: ConnectWooInput, deps?: ConnectorDeps): Promise<WooConnectResult> {
  authorize(ctx, "store.create");
  authorize(ctx, "integration.manage");
  const data = parseOrThrow(connectWooSchema, input);
  const siteUrl = normalizeSiteUrl(data.siteUrl);
  const webhookSecret = newWebhookSecret();
  const now = clock(deps);

  return db.transaction(async (tx) => {
    const [store] = await tx
      .insert(stores)
      .values({ tenantId: ctx.tenantId, name: data.name, mode: "connected", platform: PROVIDER, status: "pending_connection", websiteUrl: siteUrl })
      .returning();
    const [integration] = await tx
      .insert(integrations)
      .values({
        tenantId: ctx.tenantId,
        storeId: store!.id,
        provider: PROVIDER,
        status: "validating",
        publicSiteId: `site_${randomToken(12)}`,
        capabilities: ["catalogue_import", "order_import", "webhooks"],
      })
      .returning();
    const ids = { tenantId: ctx.tenantId, storeId: store!.id, integrationId: integration!.id };
    await upsertCredential(tx, ids, "woocommerce_rest", JSON.stringify({ key: data.consumerKey, secret: data.consumerSecret }), lastFour(data.consumerKey), ctx.userId, now);
    await upsertCredential(tx, ids, "webhook_secret", webhookSecret, "", ctx.userId, now);
    await tx.insert(connectorConnections).values({ ...ids, provider: PROVIDER, siteUrl, webhookSecretIssuedAt: now, createdAt: now, updatedAt: now });
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId: store!.id,
      actorType: "user",
      actorId: ctx.userId,
      action: "integration.created",
      targetType: "integration",
      targetId: integration!.id,
      summary: { provider: PROVIDER, keyHint: lastFour(data.consumerKey) },
      isSensitive: true,
    });
    return { store: store!, integration: integration!, webhookSecret };
  });
}

/**
 * Saves new REST keys (rotation, or reconnect after a disconnect). The integration returns to "validating":
 * new keys are untested, so the store is never shown as connected on the strength of old keys.
 * Returns a webhook secret only when a new one had to be created (reconnect).
 */
export async function saveWooCredentials(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  input: z.input<typeof wooCredentialsSchema>,
  deps?: ConnectorDeps,
): Promise<{ webhookSecret: string | null }> {
  authorize(ctx, "integration.manage");
  await getStore(db, ctx, storeId);
  const data = parseOrThrow(wooCredentialsSchema, input);
  const now = clock(deps);
  return db.transaction(async (tx) => {
    const integration = await wooIntegrationFor(tx, ctx.tenantId, storeId, true);
    const ids = { tenantId: ctx.tenantId, storeId, integrationId: integration.id };
    if (integration.status === "disconnected") {
      assertTransition(integrationTransitions, "disconnected", "authorization_pending", "Integration");
      integration.status = "authorization_pending";
    }
    await setIntegrationStatus(tx, integration, "validating", now, { disconnectedAt: null, connectedAt: null, lastErrorSummary: null });
    // An import may only run on keys that passed a test: stop it; the merchant restarts after testing the new keys.
    await cancelActiveImports(tx, ctx.tenantId, storeId, "Stopped: the WooCommerce keys were replaced. Test the connection, then start the import again.", now);
    await upsertCredential(tx, ids, "woocommerce_rest", JSON.stringify({ key: data.consumerKey, secret: data.consumerSecret }), lastFour(data.consumerKey), ctx.userId, now);
    const [hasWebhook] = await tx
      .select({ id: integrationCredentials.id })
      .from(integrationCredentials)
      .where(and(eq(integrationCredentials.tenantId, ctx.tenantId), eq(integrationCredentials.storeId, storeId), eq(integrationCredentials.kind, "webhook_secret")));
    let webhookSecret: string | null = null;
    if (!hasWebhook) {
      webhookSecret = newWebhookSecret();
      await upsertCredential(tx, ids, "webhook_secret", webhookSecret, "", ctx.userId, now);
    }
    const siteUrl = data.siteUrl ? normalizeSiteUrl(data.siteUrl) : undefined;
    await tx
      .update(connectorConnections)
      .set({
        ...(siteUrl ? { siteUrl } : {}),
        ...(webhookSecret ? { webhookSecretIssuedAt: now } : {}),
        lastTestAt: null,
        lastTestOk: null,
        lastTestReason: null,
        lastTestMessage: null,
        updatedAt: now,
      })
      .where(and(eq(connectorConnections.tenantId, ctx.tenantId), eq(connectorConnections.storeId, storeId)));
    if (siteUrl) {
      await tx.update(stores).set({ websiteUrl: siteUrl, updatedAt: now }).where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, storeId)));
    }
    await tx
      .update(stores)
      .set({ status: "pending_connection", updatedAt: now })
      .where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, storeId), eq(stores.status, "active")));
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: "integration.credentials_saved",
      targetType: "integration",
      targetId: integration.id,
      summary: { provider: PROVIDER, keyHint: lastFour(data.consumerKey), newWebhookSecret: !!webhookSecret },
      isSensitive: true,
    });
    return { webhookSecret };
  });
}

/** Issues a new webhook secret (shown once). Deliveries signed with the old secret are refused from now on. */
export async function rotateWooWebhookSecret(db: Db, ctx: TenantContext, storeId: string, deps?: ConnectorDeps): Promise<{ webhookSecret: string }> {
  authorize(ctx, "integration.manage");
  await getStore(db, ctx, storeId);
  const now = clock(deps);
  const webhookSecret = newWebhookSecret();
  await db.transaction(async (tx) => {
    const integration = await wooIntegrationFor(tx, ctx.tenantId, storeId, true);
    if (integration.status === "disconnected") throw new DomainError("validation", "Reconnect the store before issuing a webhook secret.");
    await upsertCredential(tx, { tenantId: ctx.tenantId, storeId, integrationId: integration.id }, "webhook_secret", webhookSecret, "", ctx.userId, now);
    await tx
      .update(connectorConnections)
      .set({ webhookSecretIssuedAt: now, updatedAt: now })
      .where(and(eq(connectorConnections.tenantId, ctx.tenantId), eq(connectorConnections.storeId, storeId)));
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: "integration.webhook_secret_rotated",
      targetType: "integration",
      targetId: integration.id,
      isSensitive: true,
    });
  });
  return { webhookSecret };
}

/** Removes the saved REST keys. Imports stop; the connection needs new keys before it can be tested again. */
export async function deleteWooCredentials(db: Db, ctx: TenantContext, storeId: string, deps?: ConnectorDeps): Promise<void> {
  authorize(ctx, "integration.manage");
  await getStore(db, ctx, storeId);
  const now = clock(deps);
  await db.transaction(async (tx) => {
    const integration = await wooIntegrationFor(tx, ctx.tenantId, storeId, true);
    await tx
      .delete(integrationCredentials)
      .where(and(eq(integrationCredentials.tenantId, ctx.tenantId), eq(integrationCredentials.storeId, storeId), eq(integrationCredentials.kind, "woocommerce_rest")));
    await cancelActiveImports(tx, ctx.tenantId, storeId, "Stopped: the WooCommerce keys were removed.", now);
    if (integration.status !== "disconnected" && canTransition(integrationTransitions, integration.status, "attention_required")) {
      await setIntegrationStatus(tx, integration, "attention_required", now, { lastErrorSummary: "No WooCommerce keys are saved.", connectedAt: null });
    }
    await tx
      .update(stores)
      .set({ status: "pending_connection", updatedAt: now })
      .where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, storeId), eq(stores.status, "active")));
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: "integration.credentials_deleted",
      targetType: "integration",
      targetId: integration.id,
      isSensitive: true,
    });
  });
}

/* ------------------------------------------------------------------ connection test */

export async function testWooConnection(db: Db, ctx: TenantContext, storeId: string, deps?: ConnectorDeps): Promise<ConnectionTestResult> {
  authorize(ctx, "integration.manage");
  await getStore(db, ctx, storeId);
  const integration = await wooIntegrationFor(db, ctx.tenantId, storeId);
  if (integration.status === "disconnected") throw new DomainError("validation", "This store is disconnected. Save new keys to reconnect.");
  const loaded = await loadRestCredentials(db, ctx.tenantId, storeId);
  if (!loaded) throw new DomainError("validation", "No WooCommerce keys are saved. Add your Consumer key and secret first.");

  // Network call OUTSIDE any transaction: no row locks are held while waiting on the merchant's server.
  const result = await (deps?.connector ?? wooConnector).testConnection(loaded.creds, httpOpts(deps));
  const now = clock(deps);

  await db.transaction(async (tx) => {
    const current = await wooIntegrationFor(tx, ctx.tenantId, storeId, true);
    const still = await loadRestCredentials(tx, ctx.tenantId, storeId);
    if (current.status === "disconnected" || !still || still.version !== loaded.version) {
      throw new DomainError("conflict", "The keys changed while the test was running. Run the test again.");
    }
    await tx
      .update(connectorConnections)
      .set({
        lastTestAt: now,
        lastTestOk: result.ok,
        lastTestReason: result.ok ? null : result.reason,
        lastTestMessage: result.ok ? null : result.message.slice(0, 300),
        ...(result.ok && result.currency ? { currency: result.currency } : {}),
        updatedAt: now,
      })
      .where(and(eq(connectorConnections.tenantId, ctx.tenantId), eq(connectorConnections.storeId, storeId)));
    if (result.ok) {
      const firstConnect = current.status !== "connected";
      await setIntegrationStatus(tx, current, "connected", now, { connectedAt: firstConnect ? now : current.connectedAt, lastErrorSummary: null });
      await tx
        .update(stores)
        .set({ status: "active", updatedAt: now })
        .where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, storeId), eq(stores.status, "pending_connection")));
    } else if (canTransition(integrationTransitions, current.status, "attention_required") || current.status === "attention_required") {
      await setIntegrationStatus(tx, current, "attention_required", now, { lastErrorSummary: result.message.slice(0, 300), connectedAt: null });
      await tx
        .update(stores)
        .set({ status: "pending_connection", updatedAt: now })
        .where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, storeId), eq(stores.status, "active")));
    }
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: result.ok ? "integration.test_succeeded" : "integration.test_failed",
      targetType: "integration",
      targetId: current.id,
      summary: result.ok ? { provider: PROVIDER } : { provider: PROVIDER, reason: result.reason },
    });
  });
  return result;
}

/* ------------------------------------------------------------------ import job */

export interface ImportError {
  phase: ImportPhase;
  page: number;
  message: string;
}

export interface ImportProgress {
  phase: ImportPhase | "done";
  page: number;
  variationQueue: string[];
  variationPage: number;
  counts: { categories: number; products: number; variations: number; orders: number };
  skipped: number;
  pagesFetched: number;
  ordersSince: string;
  errors: ImportError[];
  limitsReached: string[];
}

const PHASE_ORDER: ImportPhase[] = ["categories", "products", "variations", "orders"];

function initialProgress(now: Date): ImportProgress {
  return {
    phase: "categories",
    page: 1,
    variationQueue: [],
    variationPage: 1,
    counts: { categories: 0, products: 0, variations: 0, orders: 0 },
    skipped: 0,
    pagesFetched: 0,
    ordersSince: new Date(now.getTime() - IMPORT_LIMITS.recentOrderDays * 86_400_000).toISOString(),
    errors: [],
    limitsReached: [],
  };
}

function readProgress(raw: unknown, now: Date): ImportProgress {
  const p = raw as Partial<ImportProgress> | null;
  if (!p || typeof p !== "object" || !p.phase) return initialProgress(now);
  return { ...initialProgress(now), ...p } as ImportProgress;
}

function pushError(p: ImportProgress, e: ImportError) {
  if (p.errors.length < IMPORT_LIMITS.maxErrors) p.errors.push({ ...e, message: e.message.slice(0, 200) });
}

function nextPhase(p: ImportProgress) {
  const i = PHASE_ORDER.indexOf(p.phase as ImportPhase);
  p.phase = i >= 0 && i < PHASE_ORDER.length - 1 ? PHASE_ORDER[i + 1]! : "done";
  p.page = 1;
  // Skip the variations phase entirely when no variable products were seen.
  if (p.phase === "variations" && p.variationQueue.length === 0) nextPhase(p);
}

export async function startWooImport(db: Db, ctx: TenantContext, storeId: string, deps?: ConnectorDeps): Promise<Operation> {
  authorize(ctx, "connector.sync");
  await getStore(db, ctx, storeId);
  const now = clock(deps);
  return db.transaction(async (tx) => {
    // Locking the integration row serializes concurrent "Start import" clicks: one active import per store.
    const integration = await wooIntegrationFor(tx, ctx.tenantId, storeId, true);
    if (integration.status !== "connected") {
      throw new DomainError("validation", "Run a successful connection test before importing.");
    }
    const [active] = await tx
      .select()
      .from(operations)
      .where(and(eq(operations.tenantId, ctx.tenantId), eq(operations.storeId, storeId), eq(operations.kind, WOO_IMPORT_KIND), inArray(operations.status, ACTIVE_IMPORT)))
      .limit(1);
    if (active) return active;
    const [op] = await tx
      .insert(operations)
      .values({
        tenantId: ctx.tenantId,
        storeId,
        kind: WOO_IMPORT_KIND,
        status: "queued",
        input: { provider: PROVIDER },
        progress: initialProgress(now),
        maxAttempts: IMPORT_LIMITS.maxConsecutiveFailures,
        runAfter: now,
        createdByUserId: ctx.userId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: "connector.import_started",
      targetType: "operation",
      targetId: op!.id,
      summary: { provider: PROVIDER },
    });
    return op!;
  });
}

interface ClaimedImport {
  id: string;
  tenantId: string;
  storeId: string;
  lockedUntil: Date;
  attempts: number;
  maxAttempts: number;
  progress: unknown;
}

async function claimImports(db: Db, now: Date, limit: number, scope?: { tenantId: string; storeId: string }): Promise<ClaimedImport[]> {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: operations.id })
      .from(operations)
      .where(
        and(
          eq(operations.kind, WOO_IMPORT_KIND),
          scope ? and(eq(operations.tenantId, scope.tenantId), eq(operations.storeId, scope.storeId)) : undefined,
          or(
            and(eq(operations.status, "queued"), lte(operations.runAfter, now)),
            // A crashed worker's lease expired: the job is resumable from its persisted progress.
            and(eq(operations.status, "in_progress"), lt(operations.lockedUntil, now)),
          ),
        ),
      )
      .orderBy(operations.runAfter)
      .limit(limit)
      .for("update", { skipLocked: true });
    if (due.length === 0) return [];
    const lockedUntil = new Date(now.getTime() + IMPORT_LIMITS.leaseMs + Math.floor(Math.random() * 1000));
    const rows = await tx
      .update(operations)
      .set({
        status: "in_progress",
        lockedUntil,
        attempts: sql`${operations.attempts} + 1`,
        startedAt: sql`coalesce(${operations.startedAt}, ${now.toISOString()}::timestamptz)`,
        updatedAt: now,
      })
      .where(inArray(operations.id, due.map((d) => d.id)))
      .returning();
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenantId,
      storeId: r.storeId!,
      lockedUntil: r.lockedUntil!,
      attempts: r.attempts,
      maxAttempts: r.maxAttempts,
      progress: r.progress,
    }));
  });
}

/** Guarded write: only the holder of the current lease may change the job (a reclaimed job ignores a slow old worker). */
async function writeJob(db: Db | Tx, job: ClaimedImport, set: Partial<typeof operations.$inferInsert>): Promise<boolean> {
  const rows = await db
    .update(operations)
    .set(set)
    .where(and(eq(operations.id, job.id), eq(operations.tenantId, job.tenantId), eq(operations.status, "in_progress"), eq(operations.lockedUntil, job.lockedUntil)))
    .returning({ id: operations.id });
  return rows.length > 0;
}

async function finishJob(db: Db, job: ClaimedImport, status: OperationStatus, progress: ImportProgress, now: Date, errorSummary: string | null) {
  assertTransition(operationTransitions, "in_progress", status, "Import");
  const terminal = status !== "queued";
  await writeJob(db, job, {
    status,
    progress,
    lockedUntil: null,
    errorSummary,
    updatedAt: now,
    ...(terminal ? { finishedAt: now, result: { counts: progress.counts, skipped: progress.skipped, errors: progress.errors.length } } : {}),
  });
}

async function upsertCategories(db: Db, tenantId: string, storeId: string, rows: MappedCategory[], now: Date) {
  if (rows.length === 0) return;
  await db
    .insert(connectorCategories)
    .values(rows.map((r) => ({ tenantId, storeId, provider: PROVIDER, ...r, syncedAt: now })))
    .onConflictDoUpdate({
      target: [connectorCategories.tenantId, connectorCategories.storeId, connectorCategories.provider, connectorCategories.externalId],
      set: { name: sql`excluded.name`, slug: sql`excluded.slug`, parentExternalId: sql`excluded.parent_external_id`, syncedAt: now },
    });
}

export async function upsertProducts(db: Db | Tx, tenantId: string, storeId: string, rows: MappedProduct[], now: Date) {
  if (rows.length === 0) return;
  await db
    .insert(connectorProducts)
    .values(
      rows.map((r) => ({
        tenantId,
        storeId,
        provider: PROVIDER,
        kind: r.kind,
        externalId: r.externalId,
        parentExternalId: r.parentExternalId,
        name: r.name,
        productType: r.productType,
        status: r.status,
        sku: r.sku,
        price: r.price,
        regularPrice: r.regularPrice,
        stockStatus: r.stockStatus,
        stockQuantity: r.stockQuantity,
        categories: r.categories,
        permalink: r.permalink,
        externalModifiedAt: r.externalModifiedAt,
        syncedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: [connectorProducts.tenantId, connectorProducts.storeId, connectorProducts.provider, connectorProducts.kind, connectorProducts.externalId],
      set: {
        parentExternalId: sql`excluded.parent_external_id`,
        name: sql`excluded.name`,
        productType: sql`excluded.product_type`,
        status: sql`excluded.status`,
        sku: sql`excluded.sku`,
        price: sql`excluded.price`,
        regularPrice: sql`excluded.regular_price`,
        stockStatus: sql`excluded.stock_status`,
        stockQuantity: sql`excluded.stock_quantity`,
        categories: sql`excluded.categories`,
        permalink: sql`excluded.permalink`,
        externalModifiedAt: sql`excluded.external_modified_at`,
        deletedAt: null,
        syncedAt: now,
      },
      // Never let an older copy (a slow import page, a late webhook) overwrite a newer one.
      // A deleted product only comes back from a copy that was modified AFTER the deletion (a replayed old body must not resurrect it).
      setWhere: sql`(${connectorProducts.externalModifiedAt} is null or excluded.external_modified_at is null or excluded.external_modified_at >= ${connectorProducts.externalModifiedAt})
        and (${connectorProducts.deletedAt} is null or excluded.external_modified_at > ${connectorProducts.deletedAt})`,
    });
}

export async function upsertOrders(db: Db | Tx, tenantId: string, storeId: string, rows: MappedOrder[], now: Date) {
  if (rows.length === 0) return;
  await db
    .insert(connectorOrders)
    .values(rows.map((r) => ({ tenantId, storeId, provider: PROVIDER, ...r, syncedAt: now })))
    .onConflictDoUpdate({
      target: [connectorOrders.tenantId, connectorOrders.storeId, connectorOrders.provider, connectorOrders.externalId],
      set: {
        number: sql`excluded.number`,
        status: sql`excluded.status`,
        currency: sql`excluded.currency`,
        total: sql`excluded.total`,
        itemCount: sql`excluded.item_count`,
        customerExternalId: sql`excluded.customer_external_id`,
        externalCreatedAt: sql`excluded.external_created_at`,
        externalModifiedAt: sql`excluded.external_modified_at`,
        syncedAt: now,
      },
      setWhere: sql`${connectorOrders.externalModifiedAt} is null or excluded.external_modified_at is null or excluded.external_modified_at >= ${connectorOrders.externalModifiedAt}`,
    });
}

function dedupeBy<T>(rows: T[], key: (r: T) => string): T[] {
  const m = new Map<string, T>();
  for (const r of rows) m.set(key(r), r); // ON CONFLICT cannot touch the same row twice in one statement
  return [...m.values()];
}

/** Applies one fetched page to the mirror and advances the cursor. Pure with respect to the network. */
async function applyPage(db: Db, job: ClaimedImport, p: ImportProgress, items: unknown[], last: boolean, now: Date) {
  const phase = p.phase as ImportPhase;
  if (phase === "categories") {
    const ok: MappedCategory[] = [];
    for (const it of items) {
      const m = mapCategory(it);
      if (m.ok) ok.push(m.value);
      else {
        p.skipped++;
        pushError(p, { phase, page: p.page, message: m.error });
      }
    }
    await upsertCategories(db, job.tenantId, job.storeId, dedupeBy(ok, (r) => r.externalId), now);
    p.counts.categories += ok.length;
  } else if (phase === "products" || phase === "variations") {
    const parent = phase === "variations" ? p.variationQueue[0]! : null;
    const ok: MappedProduct[] = [];
    for (const it of items) {
      const m = mapProduct(it, parent);
      if (m.ok) ok.push(m.value);
      else {
        p.skipped++;
        pushError(p, { phase, page: p.page, message: m.error });
      }
    }
    await upsertProducts(db, job.tenantId, job.storeId, dedupeBy(ok, (r) => `${r.kind}:${r.externalId}`), now);
    if (phase === "products") {
      p.counts.products += ok.length;
      for (const r of ok) {
        if (r.productType === "variable" && r.variationIds.length > 0 && !p.variationQueue.includes(r.externalId)) {
          if (p.variationQueue.length < IMPORT_LIMITS.maxVariationQueue) p.variationQueue.push(r.externalId);
          else if (!p.limitsReached.includes("variations")) p.limitsReached.push("variations");
        }
      }
    } else {
      p.counts.variations += ok.length;
    }
  } else {
    const ok: MappedOrder[] = [];
    for (const it of items) {
      const m = mapOrder(it);
      if (m.ok) ok.push(m.value);
      else {
        p.skipped++;
        pushError(p, { phase, page: p.page, message: m.error });
      }
    }
    await upsertOrders(db, job.tenantId, job.storeId, dedupeBy(ok, (r) => r.externalId), now);
    p.counts.orders += ok.length;
  }
  advance(p, last);
}

function advance(p: ImportProgress, last: boolean) {
  if (p.phase === "variations") {
    const capped = p.variationPage >= IMPORT_LIMITS.maxVariationPagesPerProduct;
    if (capped && !last && !p.limitsReached.includes("variations")) p.limitsReached.push("variations");
    if (last || capped) {
      p.variationQueue.shift();
      p.variationPage = 1;
      if (p.variationQueue.length === 0) nextPhase(p);
    } else {
      p.variationPage++;
    }
    return;
  }
  const phase = p.phase as Exclude<ImportPhase, "variations">;
  const cap = IMPORT_LIMITS.maxPages[phase];
  if (last) nextPhase(p);
  else if (p.page >= cap) {
    if (!p.limitsReached.includes(phase)) p.limitsReached.push(phase);
    nextPhase(p);
  } else p.page++;
}

export interface ImportStepOptions {
  maxRequests?: number;
  deadlineAtMs?: number;
  clockMs?: () => number;
}

export type StepOutcome = OperationStatus | "lost_lease";

/** Runs one bounded step of a claimed import. Never throws for expected failures; they become job states. */
async function runClaimedStep(db: Db, job: ClaimedImport, deps: ConnectorDeps | undefined, opts: ImportStepOptions): Promise<StepOutcome> {
  const now = clock(deps);
  const p = readProgress(job.progress, now);
  const connector = deps?.connector ?? wooConnector;
  const msNow = opts.clockMs ?? Date.now;
  const maxRequests = Math.min(Math.max(opts.maxRequests ?? IMPORT_LIMITS.defaultRequestsPerStep, 1), 50);

  const [integ] = await db
    .select({ status: integrations.status })
    .from(integrations)
    .where(and(eq(integrations.tenantId, job.tenantId), eq(integrations.storeId, job.storeId), eq(integrations.provider, PROVIDER)));
  if (!integ || integ.status === "disconnected") {
    await finishJob(db, job, "cancelled", p, now, "Stopped: the store was disconnected.");
    return "cancelled";
  }
  let loaded: LoadedRest | null;
  try {
    loaded = await loadRestCredentials(db, job.tenantId, job.storeId);
  } catch (error) {
    console.error("woocommerce import: credentials unavailable", { operationId: job.id, error: safeErrorSummary(error) });
    await finishJob(db, job, "needs_attention", p, now, "Saved keys could not be read. Save your WooCommerce keys again.");
    return "needs_attention";
  }
  if (!loaded) {
    await finishJob(db, job, "cancelled", p, now, "Stopped: no WooCommerce keys are saved.");
    return "cancelled";
  }

  let requests = 0;
  let progressed = false;
  while (p.phase !== "done" && requests < maxRequests && (!opts.deadlineAtMs || msNow() < opts.deadlineAtMs)) {
    requests++;
    const phase = p.phase as ImportPhase;
    const page = phase === "variations" ? p.variationPage : p.page;
    try {
      const res = await connector.fetchPage(
        loaded.creds,
        { phase, page, parentExternalId: phase === "variations" ? p.variationQueue[0] : undefined, createdAfter: phase === "orders" ? new Date(p.ordersSince) : undefined },
        httpOpts(deps),
      );
      p.pagesFetched++;
      await applyPage(db, job, p, res.items, res.last, clock(deps));
      progressed = true;
    } catch (e) {
      if (e instanceof WooApiError && e.kind === "auth") {
        await finishJob(db, job, "needs_attention", p, clock(deps), "WooCommerce rejected the keys during the import. Check the keys have Read permission, save them and test again.");
        await db.transaction(async (tx) => {
          const current = await wooIntegrationFor(tx, job.tenantId, job.storeId, true);
          if (canTransition(integrationTransitions, current.status, "attention_required")) {
            await setIntegrationStatus(tx, current, "attention_required", clock(deps), { lastErrorSummary: "WooCommerce rejected the keys during an import.", connectedAt: null });
          }
        });
        return "needs_attention";
      }
      if (e instanceof WooApiError && (e.kind === "not_found" || e.kind === "invalid_response" || e.kind === "http")) {
        // One page or one product's variations cannot be read: record it, move on, finish as partially completed.
        pushError(p, { phase, page, message: phase === "variations" ? `Variations of product ${p.variationQueue[0]} could not be read: ${e.message}` : e.message });
        if (phase === "variations") advance(p, true);
        else nextPhase(p);
        progressed = true;
        continue;
      }
      if (e instanceof ConnectorHttpError && !e.retryable) {
        await finishJob(db, job, "needs_attention", p, clock(deps), e.message);
        return "needs_attention";
      }
      // Transient (network, timeout, 429/5xx after bounded in-request retries): back off and resume later.
      const failures = progressed ? 0 : job.attempts;
      if (failures >= job.maxAttempts) {
        await finishJob(db, job, "failed", p, clock(deps), `The store could not be reached after several tries: ${e instanceof Error ? e.message : "network error"}`);
        return "failed";
      }
      const delay = IMPORT_LIMITS.retryBaseMs * 2 ** Math.max(0, failures - 1);
      await writeJob(db, job, {
        status: "queued",
        progress: p,
        lockedUntil: null,
        runAfter: new Date(clock(deps).getTime() + delay),
        attempts: progressed ? 0 : job.attempts,
        errorSummary: "Waiting to retry: the store did not answer.",
        updatedAt: clock(deps),
      });
      return "queued";
    }
    // Persist after every page: a crash resumes from here, and re-running a page is an idempotent upsert.
    if (!(await writeJob(db, job, { progress: p, updatedAt: clock(deps) }))) return "lost_lease";
  }

  const t = clock(deps);
  if (p.phase === "done") {
    const partial = p.errors.length > 0 || p.skipped > 0 || p.limitsReached.length > 0;
    const summary = partial
      ? [
          p.errors.length ? `${p.errors.length} problem(s) recorded` : null,
          p.skipped ? `${p.skipped} record(s) skipped` : null,
          p.limitsReached.length ? `import limit reached for ${p.limitsReached.join(", ")}` : null,
        ]
          .filter(Boolean)
          .join("; ")
      : null;
    await finishJob(db, job, partial ? "partially_completed" : "completed", p, t, summary);
    return partial ? "partially_completed" : "completed";
  }
  // Budget used up: re-queue immediately for the next step (progress made, so the failure counter resets).
  await writeJob(db, job, { status: "queued", progress: p, lockedUntil: null, runAfter: t, attempts: 0, errorSummary: null, updatedAt: t });
  return "queued";
}

/** Worker entry point: claims up to `limit` due import jobs and runs one bounded step of each. */
export async function processWooImports(
  db: Db,
  opts: ImportStepOptions & { limit?: number; deps?: ConnectorDeps } = {},
): Promise<{ claimed: number; outcomes: StepOutcome[] }> {
  const now = clock(opts.deps);
  const jobs = await claimImports(db, now, Math.min(Math.max(opts.limit ?? 3, 1), 20));
  const outcomes: StepOutcome[] = [];
  for (const job of jobs) {
    if (opts.deadlineAtMs && (opts.clockMs ?? Date.now)() >= opts.deadlineAtMs) {
      // Out of time: hand the lease back untouched so the next tick picks it up.
      await writeJob(db, job, { status: "queued", lockedUntil: null, attempts: Math.max(0, job.attempts - 1), updatedAt: now });
      outcomes.push("queued");
      continue;
    }
    if (job.attempts > job.maxAttempts) {
      // Claimed again and again without finishing (e.g. a defect that crashes the step): stop it for good.
      await finishJob(db, job, "failed", readProgress(job.progress, now), now, "The import stopped after repeated internal errors. Start it again; if it keeps failing, contact support.");
      outcomes.push("failed");
      continue;
    }
    try {
      outcomes.push(await runClaimedStep(db, job, opts.deps, opts));
    } catch (error) {
      // Unexpected defect: leave the lease to expire (attempts cap ends a poison job) and keep the tick alive.
      console.error("woocommerce import step failed", { operationId: job.id, error: safeErrorSummary(error) });
      outcomes.push("in_progress");
    }
  }
  return { claimed: jobs.length, outcomes };
}

/** Merchant "Continue now": runs one bounded step of THIS store's import inline (no worker needed in development). */
export async function continueWooImport(db: Db, ctx: TenantContext, storeId: string, deps?: ConnectorDeps, opts: ImportStepOptions = {}): Promise<StepOutcome | null> {
  authorize(ctx, "connector.sync");
  await getStore(db, ctx, storeId);
  const [job] = await claimImports(db, clock(deps), 1, { tenantId: ctx.tenantId, storeId });
  if (!job) return null;
  return runClaimedStep(db, job, deps, opts);
}

/* ------------------------------------------------------------------ disconnect */

/**
 * Disconnect: integration -> disconnected, active imports cancelled, ALL stored credentials deleted (webhook
 * deliveries are refused from now on). Imported mirror data is kept, read-only and labelled with its source,
 * until the store is deleted (ADR-CON-2; merchant-facing delete/export choices are BL-INT-09).
 */
export async function disconnectWooStore(db: Db, ctx: TenantContext, storeId: string, deps?: ConnectorDeps): Promise<void> {
  authorize(ctx, "integration.manage");
  await getStore(db, ctx, storeId);
  const now = clock(deps);
  await db.transaction(async (tx) => {
    const integration = await wooIntegrationFor(tx, ctx.tenantId, storeId, true);
    assertTransition(integrationTransitions, integration.status, "disconnected", "Integration");
    await setIntegrationStatus(tx, integration, "disconnected", now, { disconnectedAt: now, connectedAt: null });
    const cancelled = await cancelActiveImports(tx, ctx.tenantId, storeId, "Stopped: the store was disconnected.", now);
    await tx.delete(integrationCredentials).where(and(eq(integrationCredentials.tenantId, ctx.tenantId), eq(integrationCredentials.storeId, storeId)));
    await tx
      .update(connectorConnections)
      .set({ webhookSecretIssuedAt: null, lastTestOk: null, lastTestAt: null, lastTestReason: null, lastTestMessage: null, updatedAt: now })
      .where(and(eq(connectorConnections.tenantId, ctx.tenantId), eq(connectorConnections.storeId, storeId)));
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
      summary: { provider: PROVIDER, importsCancelled: cancelled },
      isSensitive: true,
    });
  });
}

/* ------------------------------------------------------------------ read models (UI) */

export interface WooOverview {
  integration: Pick<Integration, "id" | "status" | "publicSiteId" | "connectedAt" | "disconnectedAt" | "lastErrorSummary" | "lastEventAt">;
  connection: Pick<ConnectorConnection, "siteUrl" | "currency" | "lastTestAt" | "lastTestOk" | "lastTestReason" | "lastTestMessage" | "webhookSecretIssuedAt" | "lastWebhookAt"> | null;
  credentials: { hasRestKeys: boolean; keyHint: string; restSavedAt: Date | null; hasWebhookSecret: boolean };
  latestImport: { id: string; status: OperationStatus; progress: ImportProgress | null; errorSummary: string | null; createdAt: Date; finishedAt: Date | null; runAfter: Date } | null;
  mirrorCounts: { products: number; variations: number; categories: number; orders: number };
  recentDeliveries: { topic: string; outcome: string; detail: string | null; receivedAt: Date }[];
}

export async function getWooOverview(db: Db, ctx: TenantContext, storeId: string): Promise<WooOverview> {
  authorize(ctx, "integration.read");
  await getStore(db, ctx, storeId);
  const integration = await wooIntegrationFor(db, ctx.tenantId, storeId);
  const scope = (t: { tenantId: AnyPgColumn; storeId: AnyPgColumn }) =>
    and(eq(t.tenantId, ctx.tenantId), eq(t.storeId, storeId));
  const [connection] = await db.select().from(connectorConnections).where(scope(connectorConnections));
  const creds = await db
    .select({ kind: integrationCredentials.kind, hint: integrationCredentials.hint, rotatedAt: integrationCredentials.rotatedAt })
    .from(integrationCredentials)
    .where(scope(integrationCredentials));
  const rest = creds.find((c) => c.kind === "woocommerce_rest");
  const [op] = await db
    .select()
    .from(operations)
    .where(and(eq(operations.tenantId, ctx.tenantId), eq(operations.storeId, storeId), eq(operations.kind, WOO_IMPORT_KIND)))
    .orderBy(desc(operations.createdAt))
    .limit(1);
  const countRows = await db
    .select({ kind: connectorProducts.kind, n: sql<number>`count(*)::int` })
    .from(connectorProducts)
    .where(and(scope(connectorProducts), sql`${connectorProducts.deletedAt} is null`))
    .groupBy(connectorProducts.kind);
  const [cat] = await db.select({ n: sql<number>`count(*)::int` }).from(connectorCategories).where(scope(connectorCategories));
  const [ord] = await db.select({ n: sql<number>`count(*)::int` }).from(connectorOrders).where(scope(connectorOrders));
  const deliveries = await db
    .select({ topic: connectorWebhookDeliveries.topic, outcome: connectorWebhookDeliveries.outcome, detail: connectorWebhookDeliveries.detail, receivedAt: connectorWebhookDeliveries.receivedAt })
    .from(connectorWebhookDeliveries)
    .where(scope(connectorWebhookDeliveries))
    .orderBy(desc(connectorWebhookDeliveries.receivedAt))
    .limit(10);
  return {
    integration: {
      id: integration.id,
      status: integration.status,
      publicSiteId: integration.publicSiteId,
      connectedAt: integration.connectedAt,
      disconnectedAt: integration.disconnectedAt,
      lastErrorSummary: integration.lastErrorSummary,
      lastEventAt: integration.lastEventAt,
    },
    connection: connection
      ? {
          siteUrl: connection.siteUrl,
          currency: connection.currency,
          lastTestAt: connection.lastTestAt,
          lastTestOk: connection.lastTestOk,
          lastTestReason: connection.lastTestReason,
          lastTestMessage: connection.lastTestMessage,
          webhookSecretIssuedAt: connection.webhookSecretIssuedAt,
          lastWebhookAt: connection.lastWebhookAt,
        }
      : null,
    credentials: { hasRestKeys: !!rest, keyHint: rest?.hint ?? "", restSavedAt: rest?.rotatedAt ?? null, hasWebhookSecret: creds.some((c) => c.kind === "webhook_secret") },
    latestImport: op
      ? { id: op.id, status: op.status, progress: op.progress ? readProgress(op.progress, op.createdAt) : null, errorSummary: op.errorSummary, createdAt: op.createdAt, finishedAt: op.finishedAt, runAfter: op.runAfter }
      : null,
    mirrorCounts: {
      products: countRows.find((r) => r.kind === "product")?.n ?? 0,
      variations: countRows.find((r) => r.kind === "variation")?.n ?? 0,
      categories: cat?.n ?? 0,
      orders: ord?.n ?? 0,
    },
    recentDeliveries: deliveries,
  };
}

export async function listImportedProducts(db: Db, ctx: TenantContext, storeId: string, limit = 25) {
  authorize(ctx, "connector.data.read");
  await getStore(db, ctx, storeId);
  return db
    .select({
      id: connectorProducts.id,
      externalId: connectorProducts.externalId,
      name: connectorProducts.name,
      sku: connectorProducts.sku,
      price: connectorProducts.price,
      stockStatus: connectorProducts.stockStatus,
      status: connectorProducts.status,
      productType: connectorProducts.productType,
      deletedAt: connectorProducts.deletedAt,
      syncedAt: connectorProducts.syncedAt,
    })
    .from(connectorProducts)
    .where(and(eq(connectorProducts.tenantId, ctx.tenantId), eq(connectorProducts.storeId, storeId), eq(connectorProducts.kind, "product")))
    .orderBy(desc(connectorProducts.syncedAt), desc(connectorProducts.externalId))
    .limit(Math.min(Math.max(limit, 1), 100));
}

export async function listImportedOrders(db: Db, ctx: TenantContext, storeId: string, limit = 25) {
  authorize(ctx, "connector.data.read");
  await getStore(db, ctx, storeId);
  return db
    .select({
      id: connectorOrders.id,
      externalId: connectorOrders.externalId,
      number: connectorOrders.number,
      status: connectorOrders.status,
      currency: connectorOrders.currency,
      total: connectorOrders.total,
      itemCount: connectorOrders.itemCount,
      externalCreatedAt: connectorOrders.externalCreatedAt,
    })
    .from(connectorOrders)
    .where(and(eq(connectorOrders.tenantId, ctx.tenantId), eq(connectorOrders.storeId, storeId)))
    .orderBy(desc(connectorOrders.externalCreatedAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}

/* ------------------------------------------------------------------ webhooks */

export const HANDLED_TOPICS = ["order.created", "order.updated", "product.created", "product.updated", "product.deleted"] as const;

export type WebhookResult =
  | { ok: true; status: "processed" | "duplicate" | "ignored" | "ping" | "rejected"; traceId: string }
  | { ok: false; httpStatus: number; code: string; message: string; traceId: string };

const TOKEN_RE = /^site_[A-Za-z0-9_-]{16}$/;

/**
 * Signed WooCommerce webhook intake. Identity comes ONLY from the URL token (the integration's public site id)
 * plus a valid signature made with that store's stored secret; nothing in the body or other headers chooses
 * the tenant or store.
 */
export async function ingestWooWebhook(
  db: Db,
  params: { token: string; topic: string | null; signature: string | null; deliveryId: string | null; rawBody: Buffer; now?: Date },
): Promise<WebhookResult> {
  const traceId = newTraceId();
  const now = params.now ?? new Date();
  const fail = (httpStatus: number, code: string, message: string): WebhookResult => ({ ok: false, httpStatus, code, message, traceId });

  if (!TOKEN_RE.test(params.token)) return fail(404, "not_found", "Unknown webhook address.");
  if (params.rawBody.length > MAX_WEBHOOK_BYTES) return fail(413, "payload_too_large", `Webhook body must be at most ${MAX_WEBHOOK_BYTES} bytes.`);

  const [target] = await db
    .select({
      integrationId: integrations.id,
      tenantId: integrations.tenantId,
      storeId: integrations.storeId,
      status: integrations.status,
      tenantStatus: tenants.status,
      storeStatus: stores.status,
    })
    .from(integrations)
    .innerJoin(tenants, eq(tenants.id, integrations.tenantId))
    .innerJoin(stores, and(eq(stores.id, integrations.storeId), eq(stores.tenantId, integrations.tenantId)))
    .where(and(eq(integrations.publicSiteId, params.token), eq(integrations.provider, PROVIDER)))
    .limit(1);
  if (!target) return fail(404, "not_found", "Unknown webhook address.");

  // WooCommerce sends an unsigned "webhook_id=<n>" ping when a webhook is saved. Answer 200 so the merchant can
  // save it, and change nothing (it proves nothing about the sender).
  // Matched on the body alone: "webhook_id=<n>" is not JSON, so it can never be a real (signed) delivery.
  if (params.rawBody.length < 64 && /^webhook_id=\d{1,20}$/.test(params.rawBody.toString("utf8").trim())) {
    return { ok: true, status: "ping", traceId };
  }
  if (target.status === "disconnected") return fail(403, "integration_disconnected", "This store is disconnected in DigiTechzo Commerce.");
  if (target.tenantStatus !== "active" || target.storeStatus === "archived" || target.storeStatus === "paused") {
    return fail(403, "store_unavailable", "This store is not accepting webhooks right now.");
  }

  const [cred] = await db
    .select({ ciphertext: integrationCredentials.ciphertext })
    .from(integrationCredentials)
    .where(and(eq(integrationCredentials.tenantId, target.tenantId), eq(integrationCredentials.storeId, target.storeId), eq(integrationCredentials.kind, "webhook_secret")))
    .limit(1);
  if (!cred) return fail(401, "invalid_signature", "Signature could not be verified.");
  let secret: string;
  try {
    secret = decryptSecret(cred.ciphertext, aad(target.tenantId, target.storeId, "webhook_secret"));
  } catch (error) {
    console.error("woocommerce webhook: secret unavailable", { traceId, error: safeErrorSummary(error) });
    return fail(500, "internal", "The webhook could not be verified. Retry later.");
  }
  if (!verifyWooSignature(params.rawBody, params.signature, secret)) {
    return fail(401, "invalid_signature", "Signature could not be verified.");
  }

  const topic = (params.topic ?? "").trim().toLowerCase().slice(0, 64);
  if (!/^[a-z_]+\.[a-z_]+$/.test(topic)) return fail(400, "invalid_topic", "Missing or malformed X-WC-Webhook-Topic header.");
  let body: unknown;
  try {
    body = JSON.parse(params.rawBody.toString("utf8"));
  } catch {
    return fail(400, "invalid_json", "Webhook body must be valid JSON.");
  }
  const deliveryId = params.deliveryId && /^[A-Za-z0-9._:-]{1,128}$/.test(params.deliveryId) ? params.deliveryId : null;
  const bodySha256 = sha256(params.rawBody.toString("latin1"));
  const handled = (HANDLED_TOPICS as readonly string[]).includes(topic);

  return db.transaction(async (tx): Promise<WebhookResult> => {
    const inserted = await tx
      .insert(connectorWebhookDeliveries)
      .values({
        tenantId: target.tenantId,
        storeId: target.storeId,
        provider: PROVIDER,
        deliveryId,
        topic,
        bodySha256,
        outcome: handled ? "processed" : "ignored",
        detail: handled ? null : "Topic not used by DigiTechzo Commerce.",
        receivedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: connectorWebhookDeliveries.id });
    if (inserted.length === 0) return { ok: true, status: "duplicate", traceId };
    const deliveryRow = inserted[0]!.id;

    await tx
      .update(connectorConnections)
      .set({ lastWebhookAt: now, updatedAt: now })
      .where(and(eq(connectorConnections.tenantId, target.tenantId), eq(connectorConnections.storeId, target.storeId)));
    await tx
      .update(integrations)
      .set({ lastEventAt: now, updatedAt: now })
      .where(and(eq(integrations.tenantId, target.tenantId), eq(integrations.id, target.integrationId)));

    if (!handled) return { ok: true, status: "ignored", traceId };

    const reject = async (detail: string): Promise<WebhookResult> => {
      await tx
        .update(connectorWebhookDeliveries)
        .set({ outcome: "failed", detail })
        .where(and(eq(connectorWebhookDeliveries.tenantId, target.tenantId), eq(connectorWebhookDeliveries.id, deliveryRow)));
      return { ok: true, status: "rejected", traceId };
    };

    if (topic === "product.deleted") {
      const id = (body as { id?: unknown } | null)?.id;
      if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return reject("Deleted product id missing.");
      await tx
        .update(connectorProducts)
        .set({ deletedAt: now, syncedAt: now })
        .where(
          and(
            eq(connectorProducts.tenantId, target.tenantId),
            eq(connectorProducts.storeId, target.storeId),
            eq(connectorProducts.provider, PROVIDER),
            eq(connectorProducts.externalId, String(id)),
          ),
        );
      return { ok: true, status: "processed", traceId };
    }
    if (topic.startsWith("product.")) {
      const parentId = (body as { parent_id?: unknown } | null)?.parent_id;
      const parent = typeof parentId === "number" && parentId > 0 ? String(parentId) : null;
      const m = mapProduct(body, parent);
      if (!m.ok) return reject(m.error);
      await upsertProducts(tx, target.tenantId, target.storeId, [m.value], now);
      return { ok: true, status: "processed", traceId };
    }
    // order.created / order.updated
    const m = mapOrder(body);
    if (!m.ok) return reject(m.error);
    await upsertOrders(tx, target.tenantId, target.storeId, [m.value], now);
    const name = orderEventName(topic, m.value.status);
    if (name) {
      const eventId = `wc.${topic}.${m.value.externalId}.${bodySha256.slice(0, 24)}`;
      const payload = {
        subject: { order_id: `wc_${m.value.externalId}`, ...(m.value.customerExternalId ? { customer_id: `wc_${m.value.customerExternalId}` } : {}) },
        data: { source: PROVIDER, status: m.value.status, total: m.value.total, currency: m.value.currency, number: m.value.number },
      };
      const occurredAt = (topic === "order.created" ? m.value.externalCreatedAt : m.value.externalModifiedAt) ?? now;
      const ev = await tx
        .insert(events)
        .values({
          tenantId: target.tenantId,
          storeId: target.storeId,
          eventId,
          eventName: name,
          schemaVersion: 1,
          source: "woocommerce_webhook",
          occurredAt: occurredAt.getTime() > now.getTime() ? now : occurredAt,
          receivedAt: now,
          payload,
          traceId,
        })
        .onConflictDoNothing({ target: [events.storeId, events.eventId] })
        .returning({ id: events.id });
      if (ev.length > 0) {
        await bumpCounter(tx as unknown as Db, { tenantId: target.tenantId, storeId: target.storeId, metric: "events_received", delta: 1, now });
        await applyAutomationsForEventSafely(tx as unknown as Db, {
          tenantId: target.tenantId,
          storeId: target.storeId,
          eventRowId: ev[0]!.id,
          eventName: name,
          occurredAt,
          payload,
          now,
        });
      }
    }
    return { ok: true, status: "processed", traceId };
  });
}
