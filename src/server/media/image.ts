/**
 * Image validation and normalisation. Pure functions over bytes: no database, no network.
 *
 * Hardening: the type is decided from the first bytes of the file (never the file name or the browser's
 * content type); only JPEG, PNG and WebP are accepted (no SVG, GIF, HEIC or anything scriptable);
 * byte size and decoded pixel count are capped (decompression bombs); output is always re-encoded
 * WebP with all metadata (EXIF, GPS, ICC comments) dropped after applying the camera orientation.
 */
import { createHash } from "node:crypto";
import { DomainError } from "@/server/modules/errors";

export type SniffedFormat = "jpeg" | "png" | "webp";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** Decoded pixel ceiling (about 40 megapixels). A phone photo is 12 to 50 MP before the browser downsizes it. */
export const MAX_INPUT_PIXELS = 40_000_000;
export const MIN_SIDE = 64;
export const RENDITION_LABELS = [1600, 800, 320] as const;
export type RenditionLabel = (typeof RENDITION_LABELS)[number];

/** Magic-byte sniffing. Returns null for anything that is not a JPEG, PNG or WebP file. */
export function sniffImage(bytes: Uint8Array): SniffedFormat | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "png";
  const ascii = (from: number, s: string) => [...s].every((c, i) => bytes[from + i] === c.charCodeAt(0));
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "webp";
  return null;
}

export const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

type Sharp = typeof import("sharp").default;
let sharpPromise: Promise<Sharp | null> | undefined;

/** sharp ships with Next.js. If it cannot be loaded on a host, image features say so instead of crashing. */
export function loadSharp(): Promise<Sharp | null> {
  return (sharpPromise ??= import("sharp").then(
    (m) => ((m as { default?: Sharp }).default ?? (m as unknown as Sharp)),
    () => null,
  ));
}

export async function requireSharp(): Promise<Sharp> {
  const s = await loadSharp();
  if (!s) throw new DomainError("unavailable", "Image processing is not available on this server, so photos cannot be uploaded yet.");
  return s;
}

export interface Rendition {
  label: RenditionLabel;
  width: number;
  height: number;
  bytes: Buffer;
}

export interface NormalisedImage {
  sourceFormat: SniffedFormat;
  width: number;
  height: number;
  contentHash: string;
  /** Largest first. Smaller buckets are skipped when the picture is not wider than the next bucket down. */
  renditions: Rendition[];
}

const invalid = (message: string) => new DomainError("validation", message, { file: message });

/** Checks size and type without decoding. Throws a DomainError with a merchant-readable message. */
export function assertUploadable(bytes: Uint8Array, maxBytes = MAX_UPLOAD_BYTES): SniffedFormat {
  if (bytes.length === 0) throw invalid("Choose a photo to upload.");
  if (bytes.length > maxBytes) throw invalid(`That photo is too large. The limit is ${Math.floor(maxBytes / (1024 * 1024))} MB.`);
  const format = sniffImage(bytes);
  if (!format) throw invalid("Use a JPEG, PNG or WebP photo. Other file types are not accepted.");
  return format;
}

/**
 * Validates, auto-orients, strips metadata and produces bounded WebP renditions.
 * `maxLabel` lets callers that only need a small working copy (try-on) avoid large encodes.
 */
async function normaliseImageNow(input: Uint8Array, opts: { maxBytes?: number; labels?: readonly RenditionLabel[] } = {}): Promise<NormalisedImage> {
  const sourceFormat = assertUploadable(input, opts.maxBytes);
  const sharp = await requireSharp();
  let meta;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", animated: false }).metadata();
  } catch {
    throw invalid("That photo could not be read. It may be damaged or too large. Try another photo.");
  }
  // The decoder must agree with the magic bytes (a PNG header on other data is refused).
  if (meta.format !== sourceFormat || !meta.width || !meta.height) throw invalid("That photo could not be read. Try another photo.");
  if (meta.width * meta.height > MAX_INPUT_PIXELS) throw invalid("That photo has too many pixels. Use a smaller photo.");
  if (Math.min(meta.width, meta.height) < MIN_SIDE) throw invalid(`That photo is too small. Use one at least ${MIN_SIDE} pixels on each side.`);

  // EXIF orientation 5..8 swaps the sides once the picture is turned upright.
  const swapped = (meta.orientation ?? 1) >= 5;
  const uprightWidth = swapped ? meta.height : meta.width;
  const labels = [...(opts.labels ?? RENDITION_LABELS)].sort((a, b) => b - a);
  const wanted = labels.filter((label, i) => i === labels.length - 1 || uprightWidth > labels[i + 1]!);

  const renditions: Rendition[] = [];
  try {
    for (const label of wanted) {
      const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", animated: false })
        .rotate() // apply the camera orientation, then drop the tag with the rest of the metadata
        .resize({ width: label, height: label * 2, fit: "inside", withoutEnlargement: true })
        .webp({ quality: label >= 1600 ? 82 : 80, effort: 4 })
        .toBuffer({ resolveWithObject: true });
      renditions.push({ label, width: info.width, height: info.height, bytes: data });
    }
  } catch {
    throw invalid("That photo could not be processed. Try another photo.");
  }
  const largest = renditions[0]!;
  return { sourceFormat, width: largest.width, height: largest.height, contentHash: sha256Hex(largest.bytes), renditions };
}

/** At most this many photos are decoded at once in this process: a burst of uploads queues instead of exhausting memory. */
const MAX_CONCURRENT_DECODES = 2;
let activeDecodes = 0;
const decodeQueue: (() => void)[] = [];
export async function normaliseImage(input: Uint8Array, opts: { maxBytes?: number; labels?: readonly RenditionLabel[] } = {}): Promise<NormalisedImage> {
  assertUploadable(input, opts.maxBytes); // cheap checks first, before waiting for a slot
  if (activeDecodes >= MAX_CONCURRENT_DECODES) await new Promise<void>((resolve) => decodeQueue.push(resolve));
  activeDecodes++;
  try {
    return await normaliseImageNow(input, opts);
  } finally {
    activeDecodes--;
    decodeQueue.shift()?.();
  }
}

/** Best stored rendition for a wanted width: the smallest one that is at least that wide, else the largest. */
export function pickRendition<T extends { width: number }>(list: readonly T[], wantedWidth: number): T | undefined {
  const sorted = [...list].sort((a, b) => a.width - b.width);
  return sorted.find((r) => r.width >= wantedWidth) ?? sorted[sorted.length - 1];
}
