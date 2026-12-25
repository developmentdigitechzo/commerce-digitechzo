import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { logger } from "@/server/logging";
import { isLookupSlug } from "@/lib/storefront-routing";
import { isSameOrigin, readLimitedBody } from "@/server/media/http";
import { isDomainError } from "@/server/modules/errors";
import { TRY_ON_MAX_BYTES, runTryOn } from "@/server/modules/ai-features";
import { getPublicStoreBySlug } from "@/server/modules/stores";
import { newTraceId } from "@/server/security/crypto";
import { RateLimiter, clientIp } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

/** Per client address: 4 previews at once, then one every 30 seconds. */
const tryOnLimiter = new RateLimiter(4, 1 / 30, 10_000, "storefront_try_on");

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * PUBLIC virtual try-on. The store is resolved on the server from the slug. The shopper's photo is used for
 * this one request only: it is not stored, logged or reused, and the preview is returned straight to the
 * shopper (`no-store`). Requires the consent field.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!isSameOrigin(req)) return json({ ok: false, message: "That request was not allowed." }, 403);
  if (!(await tryOnLimiter.takeAsync(clientIp(req.headers)))) return json({ ok: false, message: "Too many previews. Please wait a minute and try again." }, 429);
  const { slug } = await params;
  if (Number(req.headers.get("content-length") ?? 0) > TRY_ON_MAX_BYTES + 4096) return json({ ok: false, message: "That photo is too large." }, 413);
  try {
    const db = await getDb();
    const store = isLookupSlug(slug) ? await getPublicStoreBySlug(db, slug) : null;
    if (!store || store.status !== "active") return json({ ok: false, message: "Try-on is not available for this product." }, 404);
    // Read with a hard byte cap (a chunked request has no content-length) before parsing the form.
    const raw = await readLimitedBody(req, TRY_ON_MAX_BYTES + 4096);
    const form = await new Request(req.url, { method: "POST", headers: req.headers, body: raw as BodyInit }).formData();
    const photo = form.get("photo");
    if (!(photo instanceof Blob)) return json({ ok: false, message: "Choose a photo first." }, 400);
    if (photo.size > TRY_ON_MAX_BYTES) return json({ ok: false, message: "That photo is too large." }, 413);
    const result = await runTryOn(db, store, {
      productSlug: String(form.get("product") ?? ""),
      photo: new Uint8Array(await photo.arrayBuffer()),
      consent: form.get("consent") === "yes",
    });
    return new Response(new Uint8Array(result.image), {
      status: 200,
      headers: { "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store, private", "Content-Disposition": 'inline; filename="preview.webp"', "X-Preview-Label": encodeURIComponent(result.label) },
    });
  } catch (e) {
    if (isDomainError(e)) {
      const status = e.code === "not_found" ? 404 : e.code === "limit_reached" ? 429 : e.code === "unavailable" ? 503 : 400;
      return json({ ok: false, message: e.message }, status);
    }
    const referenceId = newTraceId();
    logger.error("try-on failed", { referenceId, error: e });
    return json({ ok: false, message: "The preview could not be made right now. Please try again in a moment." }, 500);
  }
}
