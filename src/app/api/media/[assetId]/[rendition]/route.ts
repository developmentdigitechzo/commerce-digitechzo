import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { imageHeaders } from "@/server/media/http";
import { resolveRendition } from "@/server/modules/media";
import { logger } from "@/server/logging";

export const dynamic = "force-dynamic";

const notFound = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

/**
 * Serves one stored rendition. Images of active products in open stores are public and cached as immutable
 * (an asset's bytes never change; a new image gets a new id). Everything else (drafts, studio candidates)
 * is only readable by a signed-in member of the owning organization and is never cached by shared caches.
 */
export async function GET(req: Request, { params }: { params: Promise<{ assetId: string; rendition: string }> }) {
  const { assetId, rendition } = await params;
  const label = /^(1600|800|320)$/.test(rendition) ? Number(rendition) : 0;
  if (!label) return notFound();
  try {
    const db = await getDb();
    const inm = req.headers.get("if-none-match");
    // Try as an anonymous reader first so public images never depend on a cookie.
    let found = await resolveRendition(db, assetId, label, null, inm);
    if (!found) {
      const session = await getSession();
      if (session?.context) found = await resolveRendition(db, assetId, label, session.context, inm);
    }
    if (!found) return notFound();
    const cache = found.isPublic ? "public, max-age=31536000, immutable" : "private, no-store";
    const headers = imageHeaders(found.etag, cache);
    if (!found.bytes) return new Response(null, { status: 304, headers });
    return new Response(new Uint8Array(found.bytes), { status: 200, headers: { ...headers, "Content-Length": String(found.bytes.length) } });
  } catch (e) {
    logger.error("media read failed", { error: e });
    return new Response("Unavailable", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
}
