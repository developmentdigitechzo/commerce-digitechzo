/**
 * AI image provider adapters (HTTP). OFF unless `resolveTenantAiProvider(ctx, "image")` returns a
 * configured provider. No call is made by default and tests mock `fetch`.
 *
 * - gemini-image: Google Generative Language API `generateContent` with image output.
 * - openai-compatible-images: any service that implements `POST {baseUrl}/images/edits` and returns base64.
 *
 * Safety: the API key travels only in a request header; errors are reduced to a category; response bodies,
 * prompts and image bytes are never logged. Result images given as a URL are refused (no server-side fetch
 * of provider-chosen addresses).
 */
import type { ProviderErrorCategory } from "@/server/ai/types";
import { assertPublicEndpoint, readJsonCapped } from "@/server/security/safe-http";
import type { TenantAiResolution } from "@/server/ai/tenant-provider";
import { PRODUCT_ACCURACY_INSTRUCTION, StudioProviderError, type ImageStudioProvider, type StudioImageRequest, type StudioImageResult } from "./types";

type Configured = Extract<TenantAiResolution, { configured: true }>;

const GEMINI_BASE = "https://generativelanguage.googleapis.com";
const MAX_RESPONSE_BYTES = 30 * 1024 * 1024;

function categoryForStatus(status: number): ProviderErrorCategory {
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 500) return "transient";
  return "permanent";
}

/** Only https endpoints with a host name or public IP; internal names are refused (the DNS check runs per call). */
export function assertSafeBaseUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new StudioProviderError("permanent");
  }
  if (u.protocol !== "https:") throw new StudioProviderError("permanent");
  if (u.username || u.password) throw new StudioProviderError("permanent");
  return u.toString().replace(/\/+$/, "");
}

async function call(url: string, init: RequestInit, signal: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    if (!url.startsWith(GEMINI_BASE)) await assertPublicEndpoint(url);
    res = await fetch(url, { ...init, signal, redirect: "error" });
  } catch {
    throw new StudioProviderError(signal.aborted ? "timeout" : "transient");
  }
  if (!res.ok) throw new StudioProviderError(categoryForStatus(res.status));
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_RESPONSE_BYTES) throw new StudioProviderError("malformed");
  try {
    return await readJsonCapped(res, MAX_RESPONSE_BYTES);
  } catch {
    throw new StudioProviderError("malformed");
  }
}

function promptFor(req: StudioImageRequest): string {
  if (req.direction.rawPrompt && req.direction.prompt) return req.direction.prompt;
  return `${PRODUCT_ACCURACY_INSTRUCTION}\n\n${req.direction.prompt ?? req.direction.description}`;
}

const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.trunc(v), 2_000_000_000) : 0);

function decodeImage(b64: unknown): Buffer {
  if (typeof b64 !== "string" || b64.length < 16 || b64.length > MAX_RESPONSE_BYTES * 1.4) throw new StudioProviderError("malformed");
  const buf = Buffer.from(b64, "base64");
  if (buf.length < 16) throw new StudioProviderError("malformed");
  return buf;
}

export function geminiImageProvider(cfg: Configured): ImageStudioProvider {
  const base = cfg.baseUrl ? assertSafeBaseUrl(cfg.baseUrl) : GEMINI_BASE;
  return {
    id: "gemini-image",
    kind: "ai",
    model: cfg.model,
    async generate(req): Promise<StudioImageResult> {
      const parts: unknown[] = [{ text: promptFor(req) }];
      for (const img of [req.source, ...(req.references ?? [])]) parts.push({ inline_data: { mime_type: img.mime, data: img.bytes.toString("base64") } });
      const json = (await call(
        `${base}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": cfg.apiKey },
          body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["IMAGE"] } }),
        },
        req.signal,
      )) as {
        candidates?: { finishReason?: string; content?: { parts?: { inlineData?: { data?: string }; inline_data?: { data?: string } }[] } }[];
        promptFeedback?: { blockReason?: string };
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      };
      const inputUnits = int(json?.usageMetadata?.promptTokenCount);
      const outputUnits = int(json?.usageMetadata?.candidatesTokenCount);
      return withBilling(cfg.model, inputUnits, outputUnits, () => {
        if (json?.promptFeedback?.blockReason) throw new StudioProviderError("policy");
        const cand = json?.candidates?.[0];
        const data = cand?.content?.parts?.map((p) => p.inlineData?.data ?? p.inline_data?.data).find(Boolean);
        if (!data) throw new StudioProviderError(cand?.finishReason && /SAFETY|PROHIBITED|BLOCK/i.test(cand.finishReason) ? "policy" : "malformed");
        return { image: decodeImage(data), model: cfg.model, inputUnits, outputUnits };
      });
    },
  };
}

export function openAiCompatibleImagesProvider(cfg: Configured): ImageStudioProvider {
  if (!cfg.baseUrl) throw new StudioProviderError("permanent");
  const base = assertSafeBaseUrl(cfg.baseUrl);
  return {
    id: "openai-compatible-images",
    kind: "ai",
    model: cfg.model,
    async generate(req): Promise<StudioImageResult> {
      const form = new FormData();
      form.set("model", cfg.model);
      form.set("prompt", promptFor(req));
      form.set("n", "1");
      const images = [req.source, ...(req.references ?? [])];
      images.forEach((img, i) => form.append(images.length > 1 ? "image[]" : "image", new Blob([new Uint8Array(img.bytes)], { type: img.mime }), `image-${i}.${img.mime.split("/")[1]}`));
      const json = (await call(`${base}/images/edits`, { method: "POST", headers: { authorization: `Bearer ${cfg.apiKey}` }, body: form }, req.signal)) as {
        data?: { b64_json?: string }[];
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const inputUnits = int(json?.usage?.input_tokens);
      const outputUnits = int(json?.usage?.output_tokens);
      return withBilling(cfg.model, inputUnits, outputUnits, () => ({ image: decodeImage(json?.data?.[0]?.b64_json), model: cfg.model, inputUnits, outputUnits }));
    },
  };
}

/** Attaches the reported units to a failure after the provider answered, so a billed call is still counted. */
function withBilling<T>(model: string, inputUnits: number, outputUnits: number, read: () => T): T {
  try {
    return read();
  } catch (e) {
    if (e instanceof StudioProviderError && inputUnits + outputUnits > 0) throw new StudioProviderError(e.category, { model, inputUnits, outputUnits });
    throw e;
  }
}

/** Builds the adapter for a configured resolution. */
export function imageProviderFor(cfg: Configured): ImageStudioProvider {
  return cfg.kind === "gemini" ? geminiImageProvider(cfg) : openAiCompatibleImagesProvider(cfg);
}
