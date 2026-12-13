import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { apiKeys, events, integrations, stores, type EventRow } from "@/server/db/schema";
import { newTraceId, sha256 } from "@/server/security/crypto";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { getStore } from "./stores";
import { SECRET_PREFIX } from "./integrations";

/** Allow-listed canonical event names (PRD §8.3–8.4, Business Logic §6.4). */
export const EVENT_NAMES = [
  "test_event",
  "product_viewed",
  "search_performed",
  "add_to_cart",
  "remove_from_cart",
  "checkout_started",
  "customer_identified",
  "order_created",
  "payment_completed",
  "order_completed",
  "order_cancelled",
  "refund_created",
] as const;

export const SUPPORTED_SCHEMA_VERSIONS = [1] as const;
export const MAX_EVENT_BYTES = 32 * 1024;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const idString = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:\-]+$/, "Use letters, numbers and . _ : - only.");

export const eventEnvelopeSchema = z.strictObject({
  event_id: idString,
  event_name: z.enum(EVENT_NAMES, { message: `event_name must be one of: ${EVENT_NAMES.join(", ")}` }),
  schema_version: z.literal(SUPPORTED_SCHEMA_VERSIONS, { message: "schema_version must be 1." }),
  occurred_at: z.iso.datetime({ offset: true, message: "occurred_at must be an ISO-8601 timestamp." }),
  subject: z
    .strictObject({
      customer_id: idString.optional(),
      order_id: idString.optional(),
      cart_id: idString.optional(),
      product_id: idString.optional(),
    })
    .optional(),
  data: z.record(z.string(), z.unknown()).default({}),
});
export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;

export type IngestResult =
  | { ok: true; status: "accepted" | "duplicate"; traceId: string; eventId: string }
  | {
      ok: false;
      httpStatus: number;
      code: string;
      message: string;
      traceId: string;
      issues?: { path: string; message: string }[];
    };

/** States from which a verified event proves the connection is healthy. */
const CONNECTABLE = ["authorization_pending", "validating", "attention_required", "degraded", "reconnecting"] as const;

function fail(
  httpStatus: number,
  code: string,
  message: string,
  traceId: string,
  issues?: { path: string; message: string }[],
): IngestResult {
  return { ok: false, httpStatus, code, message, traceId, issues };
}

/**
 * Server-to-server event intake. The tenant and store are resolved ONLY from the
 * API key — never from the request body (PRD §8.4).
 */
export async function ingestEvent(
  db: Db,
  params: { authorization: string | null; rawBody: string; now?: Date },
): Promise<IngestResult> {
  const traceId = newTraceId();
  const now = params.now ?? new Date();

  const match = /^Bearer\s+(\S+)$/i.exec(params.authorization ?? "");
  const secret = match?.[1];
  if (!secret || !secret.startsWith(SECRET_PREFIX) || secret.length > 200) {
    return fail(401, "invalid_api_key", "Missing or malformed API key. Send 'Authorization: Bearer dtz_sk_…'.", traceId);
  }

  const [key] = await db
    .select({
      id: apiKeys.id,
      tenantId: apiKeys.tenantId,
      storeId: apiKeys.storeId,
      integrationId: apiKeys.integrationId,
      revokedAt: apiKeys.revokedAt,
      integrationStatus: integrations.status,
    })
    .from(apiKeys)
    .innerJoin(
      integrations,
      and(eq(integrations.id, apiKeys.integrationId), eq(integrations.tenantId, apiKeys.tenantId)),
    )
    .where(eq(apiKeys.secretHash, sha256(secret)))
    .limit(1);

  if (!key || key.revokedAt) {
    return fail(401, "invalid_api_key", "This API key is invalid or has been revoked.", traceId);
  }
  if (key.integrationStatus === "disconnected") {
    return fail(403, "integration_disconnected", "This integration is disconnected. Reconnect it in DigiTechzo Commerce.", traceId);
  }

  if (Buffer.byteLength(params.rawBody, "utf8") > MAX_EVENT_BYTES) {
    return fail(413, "payload_too_large", `Event body must be at most ${MAX_EVENT_BYTES} bytes.`, traceId);
  }
  let json: unknown;
  try {
    json = JSON.parse(params.rawBody);
  } catch {
    return fail(400, "invalid_json", "Request body must be valid JSON.", traceId);
  }
  const parsed = eventEnvelopeSchema.safeParse(json);
  if (!parsed.success) {
    return fail(
      400,
      "invalid_event",
      "The event does not match the schema.",
      traceId,
      parsed.error.issues.map((i) => ({ path: i.path.join(".") || "(root)", message: i.message })),
    );
  }
  const env = parsed.data;
  const occurredAt = new Date(env.occurred_at);
  if (occurredAt.getTime() > now.getTime() + MAX_FUTURE_SKEW_MS) {
    return fail(400, "invalid_event", "occurred_at is in the future.", traceId, [
      { path: "occurred_at", message: "Must not be more than 5 minutes in the future." },
    ]);
  }
  if (occurredAt.getTime() < now.getTime() - MAX_AGE_MS) {
    return fail(400, "invalid_event", "occurred_at is older than 30 days.", traceId, [
      { path: "occurred_at", message: "Events older than 30 days are not accepted." },
    ]);
  }

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(events)
      .values({
        tenantId: key.tenantId,
        storeId: key.storeId,
        eventId: env.event_id,
        eventName: env.event_name,
        schemaVersion: env.schema_version,
        source: "custom_api",
        occurredAt,
        receivedAt: now,
        payload: { subject: env.subject ?? {}, data: env.data },
        traceId,
      })
      .onConflictDoNothing({ target: [events.storeId, events.eventId] })
      .returning({ id: events.id });

    await tx.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, key.id));

    if (inserted.length === 0) {
      return { ok: true as const, status: "duplicate" as const, traceId, eventId: env.event_id };
    }

    await tx
      .update(integrations)
      .set({ lastEventAt: now, updatedAt: now })
      .where(and(eq(integrations.id, key.integrationId), eq(integrations.tenantId, key.tenantId)));

    // First verified event: Waiting → Connected (conditional update = safe under concurrency).
    const promoted = await tx
      .update(integrations)
      .set({ status: "connected", connectedAt: now, lastErrorSummary: null })
      .where(
        and(
          eq(integrations.id, key.integrationId),
          eq(integrations.tenantId, key.tenantId),
          inArray(integrations.status, [...CONNECTABLE]),
        ),
      )
      .returning({ id: integrations.id });

    if (promoted.length > 0) {
      await tx
        .update(stores)
        .set({ status: "active", updatedAt: now })
        .where(and(eq(stores.id, key.storeId), eq(stores.tenantId, key.tenantId), eq(stores.status, "pending_connection")));
      await recordAudit(tx as unknown as Db, {
        tenantId: key.tenantId,
        storeId: key.storeId,
        actorType: "api_key",
        actorId: key.id,
        action: "integration.connected",
        targetType: "integration",
        targetId: key.integrationId,
        traceId,
        summary: { firstEvent: env.event_name },
      });
    }
    return { ok: true as const, status: "accepted" as const, traceId, eventId: env.event_id };
  });
}

export interface EventListItem {
  id: string;
  eventId: string;
  eventName: string;
  occurredAt: Date;
  receivedAt: Date;
  processingStatus: EventRow["processingStatus"];
  traceId: string;
}

/** Event log for the merchant UI. Payloads are not returned (minimum necessary data). */
export async function listRecentEvents(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  limit = 25,
): Promise<EventListItem[]> {
  authorize(ctx, "events.read");
  await getStore(db, ctx, storeId);
  return db
    .select({
      id: events.id,
      eventId: events.eventId,
      eventName: events.eventName,
      occurredAt: events.occurredAt,
      receivedAt: events.receivedAt,
      processingStatus: events.processingStatus,
      traceId: events.traceId,
    })
    .from(events)
    .where(and(eq(events.tenantId, ctx.tenantId), eq(events.storeId, storeId)))
    .orderBy(desc(events.receivedAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}
