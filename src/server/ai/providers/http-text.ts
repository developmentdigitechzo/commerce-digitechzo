/**
 * Text adapters for a tenant-configured AI key (gateway `ProviderAdapter`s). Built from a
 * `resolveTenantAiProvider(ctx, "text")` resolution and always used THROUGH `AiService`, so redaction,
 * the monthly cap, idempotency and the usage ledger apply. No call is made unless a key is configured.
 */
import type { TenantAiResolution } from "../tenant-provider";
import { assertPublicEndpoint, readJsonCapped } from "@/server/security/safe-http";
import { ProviderError, type ProviderAdapter, type ProviderErrorCategory, type ProviderRequest, type ProviderResult } from "../types";

type Configured = Extract<TenantAiResolution, { configured: true }>;

function category(status: number): ProviderErrorCategory {
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 500) return "transient";
  return "permanent";
}

function safeBase(raw: string): string {
  const u = new URL(raw);
  if (u.protocol !== "https:") throw new ProviderError("permanent", "AI endpoint must use https");
  if (u.username || u.password) throw new ProviderError("permanent", "AI endpoint must not contain credentials");
  return u.toString().replace(/\/+$/, "");
}

async function post(url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    if (!url.startsWith("https://generativelanguage.googleapis.com")) await assertPublicEndpoint(url);
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal, redirect: "error" });
  } catch {
    throw new ProviderError(signal.aborted ? "timeout" : "transient", "AI request did not complete");
  }
  // Provider response bodies may echo prompts: only the status reaches our errors and logs.
  if (!res.ok) throw new ProviderError(category(res.status), `AI provider answered ${res.status}`);
  try {
    return (await readJsonCapped(res, 2_000_000)) as Record<string, unknown>;
  } catch {
    throw new ProviderError("malformed", "AI provider sent an unreadable answer");
  }
}

const count = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : fallback);

export function tenantTextAdapter(cfg: Configured): ProviderAdapter {
  const id = cfg.kind === "gemini" ? "gemini" : "openai-compatible";
  const base = cfg.kind === "gemini" ? (cfg.baseUrl ? safeBase(cfg.baseUrl) : "https://generativelanguage.googleapis.com") : safeBase(cfg.baseUrl ?? "");
  return {
    id,
    models: [{ model: cfg.model, capabilities: ["text", "structured_output"], tier: "premium", maxInputUnits: 200_000 }],
    // The organization's own key: product and brand text only. Customer data is not approved to leave.
    approvedSensitivity: ["public", "internal"],
    ...(cfg.source === "tenant" ? { usageMetadata: { billing: "merchant_key" } } : {}),
    async complete(req: ProviderRequest): Promise<ProviderResult> {
      const estimate = Math.ceil(req.messages.reduce((n, m) => n + m.content.length, 0) / 3);
      if (cfg.kind === "gemini") {
        const system = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
        const json = (await post(
          `${base}/v1beta/models/${encodeURIComponent(req.model)}:generateContent`,
          { "x-goog-api-key": cfg.apiKey },
          {
            ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
            contents: req.messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
            generationConfig: { maxOutputTokens: req.maxOutputTokens, responseMimeType: "application/json" },
          },
          req.signal,
        )) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; promptFeedback?: { blockReason?: string }; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } };
        if (json.promptFeedback?.blockReason) throw new ProviderError("policy", "AI provider declined the request");
        const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
        if (!text) throw new ProviderError("malformed", "AI provider sent an empty answer");
        return { text, inputUnits: count(json.usageMetadata?.promptTokenCount, estimate), outputUnits: count(json.usageMetadata?.candidatesTokenCount, Math.ceil(text.length / 3)) };
      }
      const json = (await post(
        `${base}/chat/completions`,
        { authorization: `Bearer ${cfg.apiKey}` },
        { model: req.model, messages: req.messages, max_tokens: req.maxOutputTokens, response_format: { type: "json_object" } },
        req.signal,
      )) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const text = json.choices?.[0]?.message?.content ?? "";
      if (!text) throw new ProviderError("malformed", "AI provider sent an empty answer");
      return { text, inputUnits: count(json.usage?.prompt_tokens, estimate), outputUnits: count(json.usage?.completion_tokens, Math.ceil(text.length / 3)) };
    },
  };
}
