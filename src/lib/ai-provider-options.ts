/** Client-safe description of the AI providers a merchant can connect with their own key. */
export const AI_PROVIDER_TYPES = ["openai_compatible", "anthropic", "gemini"] as const;
export type AiProviderType = (typeof AI_PROVIDER_TYPES)[number];

export const AI_PROVIDER_LABELS: Record<AiProviderType, string> = {
  openai_compatible: "OpenAI-compatible (OpenAI, Groq, xAI, Mistral, OpenRouter, DeepSeek, Together…)",
  anthropic: "Anthropic (Claude)",
  gemini: "Google Gemini",
};

export const AI_PROVIDER_SHORT: Record<AiProviderType, string> = {
  openai_compatible: "OpenAI-compatible provider",
  anthropic: "Anthropic",
  gemini: "Google Gemini",
};

export const AI_TEST_RESULTS = ["works", "invalid_key", "model_not_found", "rate_limited", "network_blocked", "failed"] as const;
export type AiTestResult = (typeof AI_TEST_RESULTS)[number];

export const AI_TEST_MESSAGES: Record<AiTestResult, string> = {
  works: "Connection works. The provider answered with this key and model.",
  invalid_key: "The provider rejected the API key. Check that it was copied in full and is still active.",
  model_not_found: "The provider does not know this model id (or the address is wrong). Check the model id and base URL.",
  rate_limited: "The provider is rate limiting this key or the account has no credit. Try again later or check your plan with the provider.",
  network_blocked: "The provider's address could not be reached or is not allowed (it must be a public https address).",
  failed: "The provider did not complete the test request. Check the model id, then try again.",
};

export interface AiSettingsView {
  configured: boolean;
  providerType: AiProviderType | null;
  model: string | null;
  baseUrl: string | null;
  /** Last four characters of the saved key. The key itself is never sent to the browser. */
  keyLast4: string | null;
  lastTestResult: AiTestResult | null;
  lastTestedAt: string | null;
  /** False when the server has no encryption key, so a key cannot be saved yet. */
  storageReady: boolean;
  /** What answers the assistant right now. */
  engine: { kind: "rules" | "merchant_key" | "platform"; label: string };
}
