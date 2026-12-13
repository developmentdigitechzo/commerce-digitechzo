import { NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getStore } from "@/server/modules/stores";
import { getStoreIntegration } from "@/server/modules/integrations";
import { isDomainError } from "@/server/modules/errors";
import { newTraceId } from "@/server/security/crypto";

export const dynamic = "force-dynamic";

/** Authoritative, tenant-scoped status read used by the UI to follow long-running states. */
export async function GET(_req: Request, { params }: { params: Promise<{ storeId: string }> }) {
  const session = await getSession();
  if (!session?.context) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const { storeId } = await params;
  try {
    const db = await getDb();
    const store = await getStore(db, session.context, storeId);
    const integration = store.mode === "connected" ? await getStoreIntegration(db, session.context, storeId) : null;
    return NextResponse.json(
      {
        storeStatus: store.status,
        integrationStatus: integration?.status ?? null,
        lastEventAt: integration?.lastEventAt ?? null,
        checkedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    if (isDomainError(e) && (e.code === "not_found" || e.code === "forbidden")) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    const traceId = newTraceId();
    console.error(`[${traceId}] status read failed`, e);
    return NextResponse.json({ error: "internal", trace_id: traceId }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
