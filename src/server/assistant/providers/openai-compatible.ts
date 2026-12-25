/**
 * One adapter for every "OpenAI-compatible" chat completions API (OpenAI, Groq, xAI, Mistral, OpenRouter,
 * DeepSeek, Together and others): POST {base}/chat/completions with `tools`. The base URL is merchant
 * supplied, so every call goes through the SSRF-safe client.
 */
import { ProviderError, type ProviderAdapter } from "@/server/ai/types";
import { assertKnownTool, makeLlmAdapter, postJson, toolResultText, trimBase, type LlmAdapterConfig } from "./llm-http";

export const OPENAI_DEFAULT_BASE = "https://api.openai.com/v1";

interface WireToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export function createOpenAiCompatibleAdapter(config: LlmAdapterConfig): ProviderAdapter {
  return makeLlmAdapter(config, async (cfg, t, req) => {
    const base = trimBase(cfg.baseUrl || OPENAI_DEFAULT_BASE);
    const messages: Record<string, unknown>[] = [];
    if (t.system) messages.push({ role: "system", content: t.system });
    let round = 0;
    let lastIds: string[] = [];
    for (const p of t.parts) {
      if (p.kind === "user") messages.push({ role: "user", content: p.text });
      else if (p.kind === "assistant_text") messages.push({ role: "assistant", content: p.text });
      else if (p.kind === "assistant") {
        round++;
        if (p.turn.toolCalls.length === 0) {
          messages.push({ role: "assistant", content: p.turn.reply ?? "" });
          continue;
        }
        const rawIds = Array.isArray(p.turn.raw) ? (p.turn.raw as unknown[]).filter((x): x is string => typeof x === "string") : [];
        lastIds = p.turn.toolCalls.map((_, i) => (rawIds.length === p.turn.toolCalls.length ? rawIds[i]! : `call_${round}_${i}`));
        const calls: WireToolCall[] = p.turn.toolCalls.map((c, i) => ({ id: lastIds[i]!, type: "function", function: { name: c.name.replace(".", "__"), arguments: JSON.stringify(c.input) } }));
        messages.push({ role: "assistant", content: null, tool_calls: calls });
      } else {
        p.results.forEach((r, i) => messages.push({ role: "tool", tool_call_id: lastIds[i] ?? `call_${round}_${i}`, content: toolResultText(r) }));
      }
    }
    const body: Record<string, unknown> = { model: cfg.model, messages };
    // OpenAI's own API takes max_completion_tokens; most compatible servers still expect max_tokens.
    body[/^https:\/\/api\.openai\.com(\/|$)/.test(base) ? "max_completion_tokens" : "max_tokens"] = req.maxOutputTokens;
    if (cfg.tools.length > 0) body.tools = cfg.tools.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.parameters } }));

    const res = await postJson(cfg, `${base}/chat/completions`, { authorization: `Bearer ${cfg.apiKey}` }, body, req.signal);
    const choice = (Array.isArray(res.choices) ? res.choices[0] : undefined) as { message?: { content?: unknown; tool_calls?: unknown; refusal?: unknown } } | undefined;
    if (!choice?.message) throw new ProviderError("malformed", "The AI provider returned no answer.");
    if (typeof choice.message.refusal === "string" && choice.message.refusal) throw new ProviderError("policy", "The AI provider declined this request.");
    const wire = Array.isArray(choice.message.tool_calls) ? (choice.message.tool_calls as Partial<WireToolCall>[]) : [];
    const toolCalls = wire.map((w) => {
      const name = assertKnownTool(cfg, w.function?.name);
      let input: unknown;
      try {
        input = w.function?.arguments ? JSON.parse(w.function.arguments) : {};
      } catch {
        throw new ProviderError("malformed", "The model sent tool arguments that are not valid JSON.");
      }
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new ProviderError("malformed", "The model sent tool arguments that are not an object.");
      return { name, input: input as Record<string, unknown> };
    });
    const ids = wire.map((w) => (typeof w.id === "string" ? w.id : ""));
    const usage = (res.usage ?? {}) as Record<string, unknown>;
    return {
      turn: {
        toolCalls,
        reply: typeof choice.message.content === "string" ? choice.message.content.trim() || undefined : undefined,
        raw: toolCalls.length > 0 && ids.every(Boolean) ? ids : undefined,
      },
      inputUnits: usage.prompt_tokens,
      outputUnits: usage.completion_tokens,
    };
  });
}
