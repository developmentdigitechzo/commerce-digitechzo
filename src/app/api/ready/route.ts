import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { checkReadiness, type ReadinessReport } from "@/server/readiness";
import { logger } from "@/server/logging";

export const dynamic = "force-dynamic";

/**
 * Readiness for load balancers / deploy gates: database reachable (bounded) and all migrations applied.
 * /api/health stays the cheap liveness probe. Output has counts and states only: no hosts, urls or error text.
 */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  let report: ReadinessReport;
  try {
    const db = await Promise.race([
      getDb(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 5000)),
    ]);
    report = await checkReadiness(db);
  } catch (e) {
    logger.error("readiness: database handle unavailable", { error: e });
    report = { ready: false, checks: { database: "unreachable", migrations: "unknown" } };
  }
  return NextResponse.json({ status: report.ready ? "ready" : "not_ready", ...report }, { status: report.ready ? 200 : 503, headers });
}
