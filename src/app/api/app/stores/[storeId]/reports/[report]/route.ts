import { NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { exportStoreReportCsv, isReportKey } from "@/server/modules/reports";
import { newTraceId } from "@/server/security/crypto";

export const dynamic = "force-dynamic";

/** CSV download of one report. Session + `reports.read` + tenant-scoped store; bounded to 10,000 rows. */
export async function GET(req: Request, { params }: { params: Promise<{ storeId: string; report: string }> }) {
  const session = await getSession();
  if (!session?.context) return NextResponse.json({ error: "unauthenticated" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { storeId, report } = await params;
  if (!isReportKey(report)) return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const q = new URL(req.url).searchParams;
  try {
    const out = await exportStoreReportCsv(await getDb(), session.context, storeId, report, { range: q.get("range"), from: q.get("from"), to: q.get("to") });
    return new Response(out.csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${out.filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Row-Count": String(out.rows),
        "X-Truncated": out.truncated ? "true" : "false",
      },
    });
  } catch (e) {
    if (isDomainError(e)) {
      if (e.code === "not_found" || e.code === "forbidden") return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
      if (e.code === "validation") return NextResponse.json({ error: "invalid", message: e.message }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    const traceId = newTraceId();
    console.error(`[${traceId}] report export failed`, e);
    return NextResponse.json({ error: "internal", trace_id: traceId }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
