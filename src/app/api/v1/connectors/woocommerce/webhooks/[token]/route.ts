import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { ingestWooWebhook, MAX_WEBHOOK_BYTES } from "@/server/modules/woocommerce";
import { clientIp, RateLimiter } from "@/server/security/rate-limit";
import { newTraceId } from "@/server/security/crypto";
import { logger, requestIdFrom } from "@/server/logging";

export const dynamic = "force-dynamic";

const perIp = new RateLimiter(300, 20, 10_000, "woo_webhook_ip");
const perToken = new RateLimiter(120, 10, 10_000, "woo_webhook_token");
const perIpFail = new RateLimiter(40, 1, 10_000, "woo_webhook_ip_fail");

function json(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/v1/connectors/woocommerce/webhooks/{token}
 * Signed WooCommerce webhook intake. 200 processed / duplicate / ignored / ping / rejected (recorded),
 * 400 malformed, 401 bad signature, 403 disconnected, 404 unknown address, 413 too large, 429 rate limited.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    const ip = clientIp(req.headers);
    if (!(await perIp.takeAsync(ip)) || !(await perToken.takeAsync(token.slice(0, 64)))) {
      return json(429, { error: { code: "rate_limited", message: "Too many requests. Retry later." }, trace_id: newTraceId() });
    }
    const declared = Number(req.headers.get("content-length") ?? "0");
    if (declared > MAX_WEBHOOK_BYTES) {
      return json(413, { error: { code: "payload_too_large", message: `Body must be at most ${MAX_WEBHOOK_BYTES} bytes.` }, trace_id: newTraceId() });
    }
    const raw = await readLimited(req, MAX_WEBHOOK_BYTES);
    if (raw === null) {
      return json(413, { error: { code: "payload_too_large", message: `Body must be at most ${MAX_WEBHOOK_BYTES} bytes.` }, trace_id: newTraceId() });
    }
    const result = await ingestWooWebhook(await getDb(), {
      token,
      topic: req.headers.get("x-wc-webhook-topic"),
      signature: req.headers.get("x-wc-webhook-signature"),
      deliveryId: req.headers.get("x-wc-webhook-delivery-id"),
      rawBody: raw,
    });
    if (!result.ok) {
      if ((result.httpStatus === 401 || result.httpStatus === 404) && !(await perIpFail.takeAsync(ip))) {
        return json(429, { error: { code: "rate_limited", message: "Too many failed attempts." }, trace_id: result.traceId });
      }
      return json(result.httpStatus, { error: { code: result.code, message: result.message }, trace_id: result.traceId });
    }
    return json(200, { status: result.status, trace_id: result.traceId });
  } catch (e) {
    const traceId = newTraceId();
    logger.error("woocommerce webhook failed", { traceId, requestId: requestIdFrom(req.headers), route: "POST woocommerce webhook", error: e });
    return json(500, { error: { code: "internal", message: "The webhook could not be processed. Retry later." }, trace_id: traceId });
  }
}

/** Reads at most `limit` bytes as raw bytes (the signature covers the exact bytes). Null = too large. */
async function readLimited(req: NextRequest, limit: number): Promise<Buffer | null> {
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
