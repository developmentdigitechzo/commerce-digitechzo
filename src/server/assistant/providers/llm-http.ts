/**
 * Shared plumbing for live LLM adapters: one outbound POST through the SSRF-safe client, with provider
 * failures mapped to gateway error categories plus a plain "reason" used by the Test connection button.
 * Response bodies of failed calls are NEVER put in error messages or logs (they can echo parts of a key).
 */
import { ProviderError, type ModelInfo, type ProviderAdapter, type ProviderErrorCategory, type ProviderRequest, type ProviderResult } from "@/server/ai/types";
import { safePostJson, SafeHttpError, type SafeHttpDeps } from "@/server/security/safe-http";
import type { ModelTurn, ToolSpec } from "../types";
import { serialiseTurn, simplifyTools, toTranscript, type Transcript } from "./protocol";

export type LlmFailureReason = "invalid_key" | "model_not_found" | "rate_limited" | "network_blocked" | "failed";

export class LlmHttpError extends ProviderError {
  constructor(
    category: ProviderErrorCategory,
    public readonly reason: LlmFailureReason,
    message: string,
    public readonly status?: number,
  ) {
    super(category, message);
    this.name = "LlmHttpError";
  }
}

export interface LlmAdapterConfig {
  /** Gateway provider id (also the ledger's provider column). */
  id: string;
  model: string;
  apiKey: string;
  baseUrl?: string | null;
  tools: ToolSpec[];
  usageMetadata?: Record<string, string | number | boolean>;
  http?: SafeHttpDeps;
  timeoutMs?: number;
  /** Told about every failure reason (Test connection reads it). Never receives secrets. */
  onFailure?: (reason: LlmFailureReason, status?: number) => void;
}

export async function postJson(cfg: LlmAdapterConfig, url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<Record<string, unknown>> {
  const fail = (category: ProviderErrorCategory, reason: LlmFailureReason, message: string, status?: number): never => {
    cfg.onFailure?.(reason, status);
    throw new LlmHttpError(category, reason, message, status);
  };
  let res: { status: number; body: string };
  try {
    res = await safePostJson(url, { headers, body, timeoutMs: cfg.timeoutMs ?? 25_000, maxBytes: 1_000_000, signal }, cfg.http);
  } catch (e) {
    if (e instanceof SafeHttpError) {
      if (e.reason === "timeout") return fail("timeout", "failed", "The AI provider did not answer in time.");
      if (e.reason === "network") return fail("transient", "network_blocked", "The AI provider could not be reached.");
      if (e.reason === "too_large") return fail("malformed", "failed", "The AI provider's answer was too large.");
      return fail("permanent", "network_blocked", `The AI provider address was refused: ${e.message}`);
    }
    return fail("transient", "network_blocked", "The AI provider could not be reached.");
  }
  const s = res.status;
  if (s >= 200 && s < 300) {
    try {
      const v = JSON.parse(res.body) as unknown;
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* fall through */
    }
    return fail("malformed", "failed", "The AI provider's answer was not valid JSON.", s);
  }
  // Only fixed markers are looked for in an error body; the text itself is discarded.
  const marker = /API_KEY_INVALID|API key not valid|invalid_api_key|authentication_error|Incorrect API key/i.test(res.body);
  if (s === 401 || s === 403 || marker) return fail("permanent", "invalid_key", "The AI provider rejected the API key.", s);
  if (s === 404) return fail("permanent", "model_not_found", "The AI provider does not know this model (or address).", s);
  if (s === 429) return fail("rate_limited", "rate_limited", "The AI provider is rate limiting this key.", s);
  if (s === 408 || s >= 500) return fail("transient", "failed", "The AI provider had a temporary problem.", s);
  return fail("permanent", "failed", "The AI provider refused the request.", s);
}

/** Tool names a model may call. Anything else is a malformed answer, never executed. */
export function assertKnownTool(cfg: LlmAdapterConfig, name: unknown): string {
  if (typeof name !== "string" || !cfg.tools.some((t) => t.name === name)) {
    cfg.onFailure?.("failed");
    throw new ProviderError("malformed", "The model asked for a tool that does not exist.");
  }
  return name;
}

export function assertObject(cfg: LlmAdapterConfig, v: unknown): Record<string, unknown> {
  if (v === undefined || v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) {
    cfg.onFailure?.("failed");
    throw new ProviderError("malformed", "The model sent tool arguments that are not an object.");
  }
  return v as Record<string, unknown>;
}

const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n) : 0);

export interface LlmCallResult {
  turn: ModelTurn;
  inputUnits: unknown;
  outputUnits: unknown;
}

/** Builds a gateway adapter from one provider-specific `call`. */
export function makeLlmAdapter(cfg: LlmAdapterConfig, call: (cfg: LlmAdapterConfig, t: Transcript, req: ProviderRequest) => Promise<LlmCallResult>): ProviderAdapter {
  const tools = simplifyTools(cfg.tools);
  const withTools = { ...cfg, tools };
  const models: ModelInfo[] = [{ model: cfg.model, capabilities: ["text", "tool_use", "structured_output"], tier: "premium", maxInputUnits: 200_000 }];
  return {
    id: cfg.id,
    models,
    // "internal": the assistant sends the merchant's message and tool-result summaries that contain no customer PII.
    approvedSensitivity: ["public", "internal"],
    usageMetadata: cfg.usageMetadata,
    async complete(req: ProviderRequest): Promise<ProviderResult> {
      const r = await call(withTools, toTranscript(req.messages), req);
      const turn: ModelTurn = { ...r.turn, toolCalls: r.turn.toolCalls.map((c) => ({ name: c.name.replace("__", "."), input: c.input })) };
      return { text: serialiseTurn(turn), inputUnits: count(r.inputUnits), outputUnits: count(r.outputUnits) };
    },
  };
}

export const trimBase = (u: string) => u.replace(/\/+$/, "");
export const toolResultText = (r: { status: string; summary: string; data?: unknown }) =>
  `<tool_data>${JSON.stringify({ status: r.status, summary: r.summary, data: r.data ?? {} }).replace(/</g, "\\u003c")}</tool_data>`;
