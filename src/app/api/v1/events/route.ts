import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { ingestEvent, MAX_EVENT_BYTES } from "@/server/modules/events";
import { RateLimiter } from "@/server/security/rate-limit";
import { newTraceId, sha256 } from "@/server/security/crypto";

export const dynamic = "force-dynamic";

// 120 events burst, refilling at 20/s per API key; plus a coarse per-IP guard for bad keys.
const perKey = new RateLimiter(120, 20);
const perIp = new RateLimiter(60, 2);

function json(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/v1/events — trusted server-to-server event intake (custom website integration).
 * Responses: 202 accepted · 200 duplicate (idempotent replay) · 400 invalid · 401 bad key ·
 * 403 disconnected · 413 too large · 415 wrong content type · 429 rate limited.
 */
export async function POST(req: NextRequest) {
  const authorization = req.headers.get("authorization");
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limiterKey = authorization ? sha256(authorization) : `ip:${ip}`;

  if (!perKey.take(limiterKey)) {
    return json(429, { error: { code: "rate_limited", message: "Too many requests. Retry with backoff." }, trace_id: newTraceId() });
  }

  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return json(415, { error: { code: "unsupported_media_type", message: "Use Content-Type: application/json." }, trace_id: newTraceId() });
  }
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_EVENT_BYTES) {
    return json(413, { error: { code: "payload_too_large", message: `Event body must be at most ${MAX_EVENT_BYTES} bytes.` }, trace_id: newTraceId() });
  }

  const raw = await readLimited(req, MAX_EVENT_BYTES + 1);
  const result = await ingestEvent(await getDb(), { authorization, rawBody: raw });

  if (!result.ok) {
    if (result.httpStatus === 401 && !perIp.take(ip)) {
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
  return Buffer.concat(chunks).toString("utf8");
}
