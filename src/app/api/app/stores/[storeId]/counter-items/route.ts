import { NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { searchCounterItems } from "@/server/modules/counter";
import { isDomainError } from "@/server/modules/errors";
import { newTraceId } from "@/server/security/crypto";

export const dynamic = "force-dynamic";
const NO_STORE = { headers: { "Cache-Control": "no-store" } };

/**
 * Item lookup for the counter. A plain read instead of a server action: the browser sends actions one at a time,
 * so one hanging lookup would hold up every later scan, the total and Complete bill.
 */
export async function GET(req: Request, { params }: { params: Promise<{ storeId: string }> }) {
  const session = await getSession();
  if (!session?.context) return NextResponse.json({ items: [], error: "you are signed out, sign in again" }, { status: 401, ...NO_STORE });
  const { storeId } = await params;
  const term = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 80);
  try {
    return NextResponse.json({ items: await searchCounterItems(await getDb(), session.context, storeId, term) }, NO_STORE);
  } catch (e) {
    if (isDomainError(e)) return NextResponse.json({ items: [], error: e.message }, { status: e.code === "not_found" || e.code === "forbidden" ? 404 : 400, ...NO_STORE });
    const traceId = newTraceId();
    console.error(`[${traceId}] counter lookup failed`, e);
    return NextResponse.json({ items: [], error: "search failed, try again" }, { status: 500, ...NO_STORE });
  }
}
