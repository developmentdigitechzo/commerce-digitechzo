import { NextResponse } from "next/server";
import { z } from "zod";
import { MAX_MESSAGE_CHARS } from "@/lib/assistant-types";
import { getHistory, runTurn } from "@/server/assistant/orchestrator";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { setActiveStore } from "@/server/modules/accounts";
import { getStore } from "@/server/modules/stores";
import type { Db } from "@/server/db/factory";
import type { TenantContext } from "@/server/tenancy/permissions";
import { DomainError, isDomainError, type DomainErrorCode } from "@/server/modules/errors";
import { newTraceId } from "@/server/security/crypto";
import { RateLimiter } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 8_000;
/** Per user: a burst of 20 messages, refilling one every 3 seconds. */
const limiter = new RateLimiter(20, 1 / 3, 10_000, "assistant_turn");
const noStore = { "Cache-Control": "no-store" };

const bodySchema = z
  .object({
    conversationId: z.uuid().nullish(),
    /** The store on screen. Only a request: it must belong to the session's workspace. */
    storeId: z.uuid().nullish(),
    text: z.string().max(MAX_MESSAGE_CHARS).optional(),
    clientMessageId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
    confirm: z.object({ pendingId: z.uuid(), decision: z.enum(["confirm", "cancel"]) }).optional(),
  })
  .refine((b) => Boolean(b.text?.trim()) !== Boolean(b.confirm), "Send either a message or a confirmation.");

const STATUS: Record<DomainErrorCode, number> = {
  validation: 400,
  not_found: 404,
  forbidden: 403,
  conflict: 409,
  invalid_transition: 409,
  unauthenticated: 401,
  rate_limited: 429,
  limit_reached: 429,
  unavailable: 503,
};

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** Same-origin JSON only. The session cookie is SameSite=Lax; this closes the remaining cross-site paths. */
function sameOrigin(req: Request): boolean {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return false;
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function fail(e: unknown, what: string) {
  if (isDomainError(e)) return json({ error: e.code, message: e.message }, STATUS[e.code] ?? 400);
  const traceId = newTraceId();
  console.error(`[${traceId}] assistant ${what} failed`, e instanceof Error ? e.name : "error");
  return json({ error: "internal", message: `Something went wrong on our side. Nothing was changed. Reference ${traceId}.` }, 500);
}

/** The store this turn is about: the one on screen when given (a foreign id reads as missing), else the session's. */
async function storeForTurn(db: Db, ctx: TenantContext, asked: string | null | undefined, active: string | null): Promise<string | null> {
  if (!asked) return active;
  try {
    return (await getStore(db, ctx, asked)).id;
  } catch (e) {
    if (isDomainError(e) && e.code === "not_found") throw new DomainError("not_found", "The store on this page is not open any more. Reload the page and try again. Nothing was changed.");
    throw e;
  }
}

/** Conversation history (last messages), prompt chips and the engine that answers. */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session?.context) return json({ error: "unauthenticated", message: "Please sign in again." }, 401);
  try {
    const db = await getDb();
    const asked = z.uuid().safeParse(new URL(req.url).searchParams.get("storeId"));
    return json(await getHistory(db, session.context, await storeForTurn(db, session.context, asked.data, session.activeStoreId)));
  } catch (e) {
    return fail(e, "history");
  }
}

/** One assistant turn: a message, or the answer to a confirmation card. */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session?.context) return json({ error: "unauthenticated", message: "Please sign in again." }, 401);
  if (!sameOrigin(req)) return json({ error: "forbidden", message: "This request was not accepted." }, 403);
  if (!(await limiter.takeAsync(session.context.userId))) {
    return json({ error: "rate_limited", message: "You are sending messages very quickly. Wait a few seconds and try again." }, 429);
  }
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return json({ error: "validation", message: "The message could not be read." }, 400);
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return json({ error: "validation", message: "That message is too large." }, 413);
  let parsed;
  try {
    parsed = bodySchema.safeParse(JSON.parse(raw));
  } catch {
    return json({ error: "validation", message: "The message could not be read." }, 400);
  }
  if (!parsed.success) return json({ error: "validation", message: "The message could not be read." }, 400);
  try {
    const db = await getDb();
    const { sessionId } = session;
    let createdStoreId: string | undefined;
    const res = await runTurn(
      db,
      session.context,
      { activeStoreId: await storeForTurn(db, session.context, parsed.data.storeId, session.activeStoreId), onStoreCreated: async (storeId) => {
        createdStoreId = storeId;
        await setActiveStore(db, sessionId, storeId);
      } },
      { conversationId: parsed.data.conversationId ?? null, text: parsed.data.text, clientMessageId: parsed.data.clientMessageId, confirm: parsed.data.confirm },
    );
    return json({ ...res, createdStoreId });
  } catch (e) {
    return fail(e, "turn");
  }
}
