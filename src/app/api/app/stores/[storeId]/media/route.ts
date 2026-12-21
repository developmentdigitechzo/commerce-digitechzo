import { NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { logger } from "@/server/logging";
import { isSameOrigin, readLimitedBody } from "@/server/media/http";
import { MAX_UPLOAD_BYTES } from "@/server/media/image";
import { isDomainError } from "@/server/modules/errors";
import { uploadMedia } from "@/server/modules/media";
import { newTraceId } from "@/server/security/crypto";
import { RateLimiter } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

/** Per signed-in user: 20 uploads at once, then one every 3 seconds. */
const uploadLimiter = new RateLimiter(20, 1 / 3, 10_000, "media_upload");

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Photo upload. The body is the raw file bytes (no file name is sent or used). The store comes from the
 * URL and is checked against the signed-in user's organization; the type is decided from the bytes.
 */
export async function POST(req: Request, { params }: { params: Promise<{ storeId: string }> }) {
  if (!isSameOrigin(req)) return json({ ok: false, message: "That request was not allowed." }, 403);
  const session = await getSession();
  if (!session?.context) return json({ ok: false, message: "Sign in again to upload photos." }, 401);
  if (!(await uploadLimiter.takeAsync(session.context.userId))) return json({ ok: false, message: "Too many uploads. Wait a moment and try again." }, 429);
  const { storeId } = await params;
  try {
    const bytes = await readLimitedBody(req, MAX_UPLOAD_BYTES);
    const media = await uploadMedia(await getDb(), session.context, storeId, bytes);
    return json({ ok: true, media }, 201);
  } catch (e) {
    if (isDomainError(e)) {
      const status = e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : e.code === "limit_reached" ? 409 : e.code === "unavailable" ? 503 : 400;
      return json({ ok: false, message: e.message }, status);
    }
    const referenceId = newTraceId();
    logger.error("media upload failed", { referenceId, error: e });
    return json({ ok: false, message: `The photo could not be saved. Try again; if it keeps happening, contact support with reference ${referenceId}.` }, 500);
  }
}
