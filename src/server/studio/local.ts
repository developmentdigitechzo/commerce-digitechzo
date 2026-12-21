/**
 * Local studio provider: REAL, deterministic, non-generative edits of the uploaded photo, done on this
 * server with sharp. Zero cost, no network, no AI. Results are labelled "Enhanced", never "AI generated".
 * Nothing is invented: every pixel comes from the merchant's photo (plus a plain backdrop colour).
 */
import { requireSharp } from "@/server/media/image";
import { StudioProviderError, type ImageStudioProvider, type StudioDirection } from "./types";

export const LOCAL_DIRECTIONS: readonly StudioDirection[] = [
  { key: "local_balanced", label: "Balanced light", description: "Evens out brightness and contrast and sharpens slightly. Same framing." },
  { key: "local_square", label: "Square crop", description: "Square crop around the busiest part of the photo. Good for listings." },
  { key: "local_portrait", label: "Portrait 4:5", description: "Tall 4:5 crop around the busiest part of the photo. Good for phones." },
  { key: "local_backdrop", label: "On a light backdrop", description: "The whole photo, centred on a plain light square with a margin. The background of your photo is not removed." },
  { key: "local_detail", label: "Detail close-up", description: "A sharpened close-up of the middle of the photo." },
];

const BACKDROP = { r: 246, g: 245, b: 242, alpha: 1 };

export const localStudioProvider: ImageStudioProvider = {
  id: "local",
  kind: "local",
  model: null,
  async generate({ source, direction }) {
    const sharp = await requireSharp();
    const meta = await sharp(source.bytes).metadata();
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    if (!w || !h) throw new StudioProviderError("malformed");
    const short = Math.min(w, h);
    const base = () => sharp(source.bytes);
    let pipeline;
    switch (direction.key) {
      case "local_balanced":
        pipeline = base().normalise().modulate({ saturation: 1.06 }).sharpen({ sigma: 0.8 });
        break;
      case "local_square":
        pipeline = base().resize({ width: short, height: short, fit: "cover", position: sharp.strategy.attention }).normalise();
        break;
      case "local_portrait": {
        // Largest 4:5 box that fits inside the photo.
        const pw = Math.min(w, Math.floor((h * 4) / 5));
        const ph = Math.floor((pw * 5) / 4);
        pipeline = base().resize({ width: pw, height: ph, fit: "cover", position: sharp.strategy.attention }).normalise();
        break;
      }
      case "local_backdrop": {
        const side = Math.max(w, h);
        const inner = Math.round(side * 0.84);
        const pad = Math.round((side - inner) / 2);
        pipeline = base()
          .resize({ width: inner, height: inner, fit: "contain", background: BACKDROP })
          .extend({ top: pad, bottom: side - inner - pad, left: pad, right: side - inner - pad, background: BACKDROP })
          .flatten({ background: BACKDROP });
        break;
      }
      case "local_detail": {
        const cw = Math.max(64, Math.round(w * 0.6));
        const ch = Math.max(64, Math.round(h * 0.6));
        pipeline = base()
          .extract({ left: Math.floor((w - cw) / 2), top: Math.floor((h - ch) / 2), width: Math.min(cw, w), height: Math.min(ch, h) })
          .sharpen({ sigma: 1.2 });
        break;
      }
      default:
        throw new StudioProviderError("permanent");
    }
    const image = await pipeline.webp({ quality: 92 }).toBuffer();
    return { image, model: null, inputUnits: 0, outputUnits: 0 };
  },
};
