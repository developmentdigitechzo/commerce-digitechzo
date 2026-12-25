/**
 * Anthropic Messages API adapter with tool use.
 *
 * Raw HTTPS on purpose (not the SDK): every merchant-key call in this product must go through the one
 * SSRF-safe, size-capped, injectable HTTP client, and the model id is whatever the merchant configured.
 * No sampling parameters, no `thinking` and no forced `tool_choice` are sent, because current models
 * reject some of them; the model's own content blocks (including thinking blocks) are replayed unchanged.
 */
import { ProviderError, type ProviderAdapter } from "@/server/ai/types";
import { assertKnownTool, assertObject, makeLlmAdapter, postJson, toolResultText, trimBase, type LlmAdapterConfig } from "./llm-http";

export const ANTHROPIC_DEFAULT_BASE = "https://api.anthropic.com";
export const ANTHROPIC_VERSION = "2023-06-01";

type Block = Record<string, unknown>;

export function createAnthropicAdapter(config: LlmAdapterConfig): ProviderAdapter {
  return makeLlmAdapter(config, async (cfg, t, req) => {
    const messages: { role: "user" | "assistant"; content: string | Block[] }[] = [];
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
        const raw = Array.isArray(p.turn.raw) ? (p.turn.raw as Block[]) : [];
        const rawUses = raw.filter((b) => b.type === "tool_use");
        if (rawUses.length === p.turn.toolCalls.length) {
          lastIds = rawUses.map((b) => String(b.id));
          messages.push({ role: "assistant", content: raw });
        } else {
          lastIds = p.turn.toolCalls.map((_, i) => `toolu_r${round}_${i}`);
          messages.push({ role: "assistant", content: p.turn.toolCalls.map((c, i) => ({ type: "tool_use", id: lastIds[i], name: c.name.replace(".", "__"), input: c.input })) });
        }
      } else {
        // All results of one round go back in ONE user message.
        messages.push({ role: "user", content: p.results.map((r, i) => ({ type: "tool_result", tool_use_id: lastIds[i] ?? `toolu_r${round}_${i}`, content: toolResultText(r), ...(r.status === "failed" ? { is_error: true } : {}) })) });
      }
    }
    const body: Record<string, unknown> = { model: cfg.model, max_tokens: req.maxOutputTokens, messages };
    if (t.system) body.system = t.system;
    if (cfg.tools.length > 0) body.tools = cfg.tools.map((tool) => ({ name: tool.name, description: tool.description, input_schema: { type: "object", properties: {}, ...tool.parameters } }));

    const res = await postJson(
      cfg,
      `${trimBase(cfg.baseUrl || ANTHROPIC_DEFAULT_BASE)}/v1/messages`,
      { "x-api-key": cfg.apiKey, "anthropic-version": ANTHROPIC_VERSION },
      body,
      req.signal,
    );
    // Always look at stop_reason before reading content: a refusal is HTTP 200.
    if (res.stop_reason === "refusal") throw new ProviderError("policy", "The AI provider declined this request.");
    if (!Array.isArray(res.content)) throw new ProviderError("malformed", "The AI provider returned no answer.");
    const blocks = res.content as Block[];
    const toolCalls = [];
    let reply = "";
    for (const b of blocks) {
      if (b.type === "tool_use") {
        if (typeof b.id !== "string") throw new ProviderError("malformed", "The model sent a tool call without an id.");
        toolCalls.push({ name: assertKnownTool(cfg, b.name), input: assertObject(cfg, b.input) });
      } else if (b.type === "text" && typeof b.text === "string") reply += b.text;
    }
    // A tool call cut off by the token limit is incomplete and must not run.
    if (res.stop_reason === "max_tokens" && toolCalls.length > 0) throw new ProviderError("malformed", "The model's tool call was cut off.");
    const usage = (res.usage ?? {}) as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === "number" ? v : 0);
    return {
      turn: { toolCalls, reply: reply.trim() || undefined, raw: toolCalls.length > 0 ? blocks : undefined },
      inputUnits: n(usage.input_tokens) + n(usage.cache_creation_input_tokens) + n(usage.cache_read_input_tokens),
      outputUnits: usage.output_tokens,
    };
  });
}
