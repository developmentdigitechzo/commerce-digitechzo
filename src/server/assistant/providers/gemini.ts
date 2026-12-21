/**
 * Google Gemini adapter (generateContent with function calling). Raw HTTPS through the SSRF-safe client.
 * The model's own content (including thought signatures) is echoed back unchanged on the next round.
 */
import { ProviderError, type ProviderAdapter } from "@/server/ai/types";
import { assertKnownTool, assertObject, makeLlmAdapter, postJson, toolResultText, trimBase, type LlmAdapterConfig } from "./llm-http";

export const GEMINI_DEFAULT_BASE = "https://generativelanguage.googleapis.com";

type Part = Record<string, unknown>;

export function createGeminiAdapter(config: LlmAdapterConfig): ProviderAdapter {
  return makeLlmAdapter(config, async (cfg, t, req) => {
    const contents: { role: "user" | "model"; parts: Part[] }[] = [];
    for (let i = 0; i < t.parts.length; i++) {
      const p = t.parts[i]!;
      if (p.kind === "user") contents.push({ role: "user", parts: [{ text: p.text }] });
      else if (p.kind === "assistant_text") contents.push({ role: "model", parts: [{ text: p.text }] });
      else if (p.kind === "assistant") {
        const raw = p.turn.raw as { parts?: Part[] } | undefined;
        const parts: Part[] =
          raw && Array.isArray(raw.parts) && raw.parts.length > 0
            ? raw.parts
            : p.turn.toolCalls.length > 0
              ? p.turn.toolCalls.map((c) => ({ functionCall: { name: c.name.replace(".", "__"), args: c.input } }))
              : [{ text: p.turn.reply ?? "" }];
        contents.push({ role: "model", parts });
      } else {
        const prev = t.parts[i - 1];
        const names = prev?.kind === "assistant" ? prev.turn.toolCalls.map((c) => c.name.replace(".", "__")) : [];
        contents.push({
          role: "user",
          parts: p.results.map((r, n) => ({ functionResponse: { name: names[n] ?? r.name.replace(".", "__"), response: { result: toolResultText(r) } } })),
        });
      }
    }
    const body: Record<string, unknown> = {
      contents,
      generationConfig: { maxOutputTokens: req.maxOutputTokens },
    };
    if (t.system) body.systemInstruction = { parts: [{ text: t.system }] };
    if (cfg.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: cfg.tools.map((tool) => {
            const props = (tool.parameters.properties ?? {}) as Record<string, unknown>;
            return Object.keys(props).length > 0 ? { name: tool.name, description: tool.description, parameters: tool.parameters } : { name: tool.name, description: tool.description };
          }),
        },
      ];
    }
    const url = `${trimBase(cfg.baseUrl || GEMINI_DEFAULT_BASE)}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const res = await postJson(cfg, url, { "x-goog-api-key": cfg.apiKey }, body, req.signal);

    const feedback = res.promptFeedback as { blockReason?: string } | undefined;
    if (feedback?.blockReason) throw new ProviderError("policy", "The AI provider declined this request.");
    const candidate = (Array.isArray(res.candidates) ? res.candidates[0] : undefined) as { content?: { parts?: Part[] }; finishReason?: string } | undefined;
    if (!candidate) throw new ProviderError("malformed", "The AI provider returned no answer.");
    if (candidate.finishReason === "MALFORMED_FUNCTION_CALL") throw new ProviderError("malformed", "The model produced a broken tool call.");
    if (candidate.finishReason === "SAFETY" || candidate.finishReason === "PROHIBITED_CONTENT") throw new ProviderError("policy", "The AI provider declined this request.");
    const parts = Array.isArray(candidate.content?.parts) ? candidate.content!.parts! : [];
    const toolCalls = [];
    let reply = "";
    for (const part of parts) {
      const fc = part.functionCall as { name?: unknown; args?: unknown } | undefined;
      if (fc) toolCalls.push({ name: assertKnownTool(cfg, fc.name), input: assertObject(cfg, fc.args) });
      else if (typeof part.text === "string" && part.thought !== true) reply += part.text;
    }
    const usage = (res.usageMetadata ?? {}) as Record<string, unknown>;
    const out = (typeof usage.candidatesTokenCount === "number" ? usage.candidatesTokenCount : 0) + (typeof usage.thoughtsTokenCount === "number" ? usage.thoughtsTokenCount : 0);
    return {
      turn: { toolCalls, reply: reply.trim() || undefined, raw: toolCalls.length > 0 ? { parts } : undefined },
      inputUnits: usage.promptTokenCount,
      outputUnits: out,
    };
  });
}
