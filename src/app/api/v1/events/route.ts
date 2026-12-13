import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { ingestEvent, MAX_EVENT_BYTES } from "@/server/modules/events";
import { clientIp, RateLimiter } from "@/server/security/rate-limit";
import { newTraceId } from "@/server/security/crypto";
import { logger, requestIdFrom } from "@/server/logging";

export const dynamic = "force-dynamic";

// Checked before any DB work, on every request: a coarse per-IP ceiling.
const perIpAll = new RateLimiter(600, 50, 10_000, "events_ip_all");
// Per resolved API key (keyed by key id, so random Authorization headers can't mint buckets).
const perKey = new RateLimiter(120, 20, 10_000, "events_key");
// Stricter per-IP budget for failed authentication (key guessing).
const perIpAuthFail = new RateLimiter(60, 2, 10_000, "events_ip_authfail");

function json(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/v1/events — trusted server-to-server event intake (custom website integration).
 * Responses: 202 accepted · 200 duplicate (idempotent replay) · 400 invalid · 401 bad key ·
 * 403 disconnected · 413 too large · 415 wrong content type · 429 rate limited.
 */
export async function POST(req: NextRequest) {
  try {
    return await handle(req);
  } catch (e) {
    const traceId = newTraceId();
    logger.error("event intake failed", { traceId, requestId: requestIdFrom(req.headers), route: "POST /api/v1/events", error: e });
    return json(500, { error: { code: "internal", message: "The event could not be processed. Retry later." }, trace_id: traceId });
  }
}

async function handle(req: NextRequest) {
  const authorization = req.headers.get("authorization");
  const ip = clientIp(req.headers);

  if (!(await perIpAll.takeAsync(ip))) {
    return json(429, { error: { code: "rate_limited", message: "Too many requests. Retry with backoff." }, trace_id: newTraceId() });
  }

  const contentType = req.headers.get("content-type") ?? "";
  if (!/^application\/json\s*(;|$)/i.test(contentType)) {
    return json(415, { error: { code: "unsupported_media_type", message: "Use Content-Type: application/json." }, trace_id: newTraceId() });
  }
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_EVENT_BYTES) {
    return json(413, { error: { code: "payload_too_large", message: `Event body must be at most ${MAX_EVENT_BYTES} bytes.` }, trace_id: newTraceId() });
  }

  const raw = await readLimited(req, MAX_EVENT_BYTES + 1);
  const result = await ingestEvent(await getDb(), {
    authorization,
    rawBody: raw,
    allowKey: (keyId) => perKey.takeAsync(keyId),
  });

  if (!result.ok) {
    if (result.httpStatus === 401 && !(await perIpAuthFail.takeAsync(ip))) {
      return json(429, { error: { code: "rate_limited", message: "Too many failed attempts." }, trace_id: result.traceId });
    }
    return json(result.httpStatus, {
      error: { code: result.code, message: result.message, issues: result.issues },
      trace_id: result.traceId,
    });
  }
  return json(result.status === "accepted" ? 202 : 200, {
    status: result.status,
    event_id: result.eventId,
    trace_id: result.traceId,
  });
}

/** Reads at most `limit` bytes so a huge body without Content-Length cannot exhaust memory. */
async function readLimited(req: NextRequest, limit: number): Promise<string> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      // Return an oversized marker; ingestEvent rejects it with 413.
      return "x".repeat(limit);
    }
    chunks.push(value);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    return "\u0000invalid-utf8"; // not valid JSON -> ingestEvent answers 400 invalid_json
  }
}
