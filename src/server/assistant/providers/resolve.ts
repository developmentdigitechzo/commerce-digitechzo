/**
 * Which engine answers a tenant's assistant message.
 *
 * Order: the tenant's own provider key -> the platform-managed provider (only when configured AND approved
 * by env) -> the built-in rules engine. The rules engine is always available and is the fallback when a
 * live call fails. Every engine runs behind the AI gateway, so every call is tenant-attributed and metered.
 */
import { AI_PROVIDER_SHORT, type AiProviderType, type AiTestResult } from "@/lib/ai-provider-options";
import { CircuitBreaker } from "@/server/ai/router";
import { AiService } from "@/server/ai/service";
import type { ProviderAdapter } from "@/server/ai/types";
import type { Db } from "@/server/db/factory";
import { loadTenantProvider, recordAiTestResult, type AiSettingsDeps, type TenantProvider } from "@/server/modules/ai-settings";
import { DomainError } from "@/server/modules/errors";
import type { SafeHttpDeps } from "@/server/security/safe-http";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import type { ToolSpec } from "../types";
import { createAnthropicAdapter } from "./anthropic";
import { createGeminiAdapter } from "./gemini";
import type { LlmAdapterConfig, LlmFailureReason } from "./llm-http";
import { createOpenAiCompatibleAdapter } from "./openai-compatible";
import { RulesProvider } from "./rules";

export type EngineKind = "rules" | "merchant_key" | "platform";

export interface Engine {
  kind: EngineKind;
  /** Plain label for the merchant, e.g. "your Google Gemini key". */
  label: string;
  service: AiService;
}

export interface ResolvedEngines {
  /** Live provider, when one is configured. */
  primary: Engine | null;
  rules: Engine;
  /** Plain note when a configured engine could not be used at all (e.g. the saved key cannot be read). */
  warning?: string;
}

export interface ResolveDeps extends AiSettingsDeps {
  http?: SafeHttpDeps;
  /** Test hook: replaces the live adapter that would be built. */
  adapterFor?: (kind: "merchant_key" | "platform", cfg: LlmAdapterConfig, type: AiProviderType) => ProviderAdapter;
}

export const PLATFORM_GEMINI_ID = "google-gemini";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";

export function buildAdapter(type: AiProviderType, cfg: LlmAdapterConfig): ProviderAdapter {
  if (type === "anthropic") return createAnthropicAdapter(cfg);
  if (type === "gemini") return createGeminiAdapter(cfg);
  return createOpenAiCompatibleAdapter(cfg);
}

function serviceFor(db: Db, provider: ProviderAdapter, opts: { capExempt: boolean; retries: number }): AiService {
  return new AiService(db, {
    providers: [provider],
    routing: { version: "assistant-1", preferences: { default: [provider.id] }, maxFallbacks: 0 },
    breaker: new CircuitBreaker(),
    timeoutMs: 30_000,
    maxRetries: opts.retries,
    totalDeadlineMs: 70_000,
    capExempt: opts.capExempt,
  });
}

export function rulesEngine(db: Db): Engine {
  return { kind: "rules", label: "the built-in assistant", service: serviceFor(db, new RulesProvider(), { capExempt: true, retries: 0 }) };
}

/** The platform provider is live only when BOTH switches are set and a key is present. Off by default. */
export function platformConfig(env: Record<string, string | undefined> = process.env): { model: string; apiKey: string } | null {
  if (env.ASSISTANT_PROVIDER?.trim().toLowerCase() !== "gemini") return null;
  if (env.AI_LIVE_PROVIDER_APPROVED?.trim().toLowerCase() !== "true") return null;
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return { model: env.ASSISTANT_GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL, apiKey };
}

function merchantCfg(p: TenantProvider, tools: ToolSpec[], deps: ResolveDeps, onFailure?: (r: LlmFailureReason) => void): LlmAdapterConfig {
  return {
    id: `merchant-${p.providerType.replace("_", "-")}`,
    model: p.model,
    apiKey: p.apiKey,
    baseUrl: p.baseUrl,
    tools,
    usageMetadata: { billing: "merchant_key", engine: p.providerType },
    http: deps.http,
    onFailure,
  };
}

export async function resolveEngines(db: Db, ctx: TenantContext, tools: ToolSpec[], deps: ResolveDeps = {}): Promise<ResolvedEngines> {
  const rules = rulesEngine(db);
  const own = await loadTenantProvider(db, ctx.tenantId, deps);
  let warning: string | undefined;
  if (own === "unreadable") {
    warning = "Your saved AI provider key could not be read, so it was not used. An owner or admin can save it again in Settings → AI provider.";
  } else if (own) {
    const cfg = merchantCfg(own, tools, deps);
    const adapter = deps.adapterFor?.("merchant_key", cfg, own.providerType) ?? buildAdapter(own.providerType, cfg);
    return { primary: { kind: "merchant_key", label: `your ${AI_PROVIDER_SHORT[own.providerType]} key (${own.model})`, service: serviceFor(db, adapter, { capExempt: true, retries: 1 }) }, rules };
  }
  const platform = platformConfig(deps.env);
  if (platform) {
    const cfg: LlmAdapterConfig = { id: PLATFORM_GEMINI_ID, model: platform.model, apiKey: platform.apiKey, tools, usageMetadata: { billing: "platform", engine: "gemini" }, http: deps.http };
    const adapter = deps.adapterFor?.("platform", cfg, "gemini") ?? createGeminiAdapter(cfg);
    return { primary: { kind: "platform", label: "the DigiTechzo AI assistant", service: serviceFor(db, adapter, { capExempt: false, retries: 1 }) }, rules, warning };
  }
  return { primary: null, rules, warning };
}

/** Label of the engine that would answer, without decrypting anything. */
export async function describeEngine(db: Db, ctx: TenantContext, env: Record<string, string | undefined> = process.env): Promise<{ kind: EngineKind; label: string }> {
  const { getAiSettingsRow } = await import("@/server/modules/ai-settings");
  const row = await getAiSettingsRow(db, ctx.tenantId);
  if (row) return { kind: "merchant_key", label: `${AI_PROVIDER_SHORT[row.providerType as AiProviderType]} (${row.model}), your own key` };
  if (platformConfig(env)) return { kind: "platform", label: "DigiTechzo AI assistant" };
  return { kind: "rules", label: "Built-in assistant" };
}

/**
 * "Test connection": ONE minimal real call with the saved key, through the gateway so it is metered as
 * merchant-key usage. Returns a truthful result and stores it; never returns provider text.
 */
export async function testAiConnection(db: Db, ctx: TenantContext, deps: ResolveDeps = {}): Promise<AiTestResult> {
  authorize(ctx, "ai.settings.manage");
  const own = await loadTenantProvider(db, ctx.tenantId, deps);
  if (!own) throw new DomainError("not_found", "Save a provider and key first.");
  if (own === "unreadable") throw new DomainError("unavailable", "The saved key cannot be read with the server's current encryption key. Save the key again.");
  let reason: LlmFailureReason | null = null;
  const cfg = { ...merchantCfg(own, [], deps, (r) => (reason = r)), timeoutMs: 20_000 };
  const adapter = deps.adapterFor?.("merchant_key", cfg, own.providerType) ?? buildAdapter(own.providerType, cfg);
  const service = serviceFor(db, adapter, { capExempt: true, retries: 0 });
  let result: AiTestResult;
  try {
    await service.invoke(
      ctx,
      {
        requestId: `assistant-test:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`,
        featureKey: "assistant.connection_test",
        taskType: "reasoning",
        messages: [{ role: "user", content: "Connection test. Reply with the single word OK." }],
        maxOutputTokens: 64,
        dataSensitivity: "public",
      },
      { permission: "ai.settings.manage" },
    );
    result = "works";
  } catch (e) {
    if (e instanceof DomainError && e.code !== "unavailable") throw e;
    result = reason ?? "failed";
  }
  await recordAiTestResult(db, ctx, result);
  return result;
}
