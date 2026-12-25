/** Small HTTP helpers shared by the media routes. */
import { DomainError } from "@/server/modules/errors";

/** State-changing custom routes accept same-origin browser requests only (server actions get this from Next). */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") === "same-origin";
  try {
    const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host");
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Reads a request body up to `maxBytes`. Stops early instead of buffering an oversized upload. */
export async function readLimitedBody(req: Request, maxBytes: number): Promise<Uint8Array> {
  const tooLarge = new DomainError("validation", `That photo is too large. The limit is ${Math.floor(maxBytes / (1024 * 1024))} MB.`, { file: "Too large." });
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw tooLarge;
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** Response headers for image bytes: fixed type, never sniffed, never rendered as a document. */
export function imageHeaders(etag: string, cache: string): Record<string, string> {
  return {
    "Content-Type": "image/webp",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": 'inline; filename="image.webp"',
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-site",
    "Cache-Control": cache,
    ETag: etag,
  };
}
