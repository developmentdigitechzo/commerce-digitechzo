/**
 * The built-in assistant engine as a gateway provider. Deterministic, no network, no cost (0 units).
 * It is the default engine and the fallback when a live provider fails.
 */
import type { ModelInfo, ProviderAdapter, ProviderRequest, ProviderResult } from "@/server/ai/types";
import { decodeState, isToolResults, serialiseTurn } from "./protocol";
import { parseIntent } from "./rules-parser";

export const RULES_PROVIDER_ID = "assistant-rules";
export const RULES_MODEL = "rules-v1";

export class RulesProvider implements ProviderAdapter {
  readonly id = RULES_PROVIDER_ID;
  readonly models: ModelInfo[] = [{ model: RULES_MODEL, capabilities: ["text", "tool_use", "structured_output"], tier: "premium", maxInputUnits: 1_000_000 }];
  readonly approvedSensitivity: ProviderAdapter["approvedSensitivity"] = ["public", "internal", "customer_data"];
  readonly usageMetadata = { billing: "none", engine: "rules" };

  async complete(req: ProviderRequest): Promise<ProviderResult> {
    const last = [...req.messages].reverse().find((m) => m.role === "user");
    // Tool results are never parsed for intent: the rules engine only ever reads the merchant's own message.
    const turn = !last || isToolResults(last.content) ? { toolCalls: [] } : parseIntent(last.content, decodeState(req.messages)?.memory ?? null);
    return { text: serialiseTurn(turn), inputUnits: 0, outputUnits: 0 };
  }
}
