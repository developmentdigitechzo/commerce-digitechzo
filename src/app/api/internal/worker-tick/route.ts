import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { senderFromEnv } from "@/server/modules/test-outbox-sender";
import { clientIp, RateLimiter } from "@/server/security/rate-limit";
import { newTraceId } from "@/server/security/crypto";
import { checkWorkerAuth } from "@/server/worker/auth";
import { reverifyLimitFromEnv, runWorkerTick } from "@/server/worker/tick";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Hosting hint: a tick is hard-bounded to well under this (see TICK_DEFAULTS). */
export const maxDuration = 60;

// Coarse per-IP ceiling checked BEFORE the secret (limits guessing), and a global ceiling on real ticks.
const perIp = new RateLimiter(20, 1 / 3, 10_000, "worker_tick_ip");
const globalTicks = new RateLimiter(6, 1 / 10);
let inFlight = false;

function json(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });
}

/**
 * POST /api/internal/worker-tick: runs ONE bounded worker pass. For an external cron or hosting
 * scheduler. Requires `Authorization: Bearer $WORKER_SECRET`. The request body and query are ignored:
 * the caller cannot widen any limit. 200 done · 401 bad secret · 429 busy/rate limited · 503 not configured.
 */
export async function POST(req: NextRequest) {
  if (!(await perIp.takeAsync(clientIp(req.headers)))) {
    return json(429, { error: { code: "rate_limited" } }, { "Retry-After": "10" });
  }
  const auth = checkWorkerAuth(req.headers.get("authorization"), process.env.WORKER_SECRET);
  if (auth === "not_configured") return json(503, { error: { code: "worker_not_configured" } });
  if (auth !== "ok") return json(401, { error: { code: "unauthorized" } });
  if (inFlight || !globalTicks.take("tick")) {
    return json(429, { error: { code: "busy" } }, { "Retry-After": "10" });
  }
  inFlight = true;
  try {
    const db = await getDb();
    const r = await runWorkerTick(db, { sender: senderFromEnv(db), reverifyDomainsLimit: reverifyLimitFromEnv() });
    // Counts only: no tenant data leaves this response.
    return json(200, {
      status: "ok",
      started_at: r.startedAt,
      duration_ms: r.durationMs,
      time_budget_reached: r.timeBudgetReached,
      runs: r.runs,
      reconciled_stores: r.reconciledStores,
    });
  } catch (e) {
    const traceId = newTraceId();
    console.error(`[${traceId}] worker tick failed`, e instanceof Error ? e.message : "unknown");
    return json(500, { error: { code: "internal" }, trace_id: traceId });
  } finally {
    inFlight = false;
  }
}
