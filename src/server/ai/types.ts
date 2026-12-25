/** Provider-neutral AI contracts. Product modules depend ONLY on these, never on a provider SDK. */

export const TASK_TYPES = [
  "text_generation",
  "structured_extraction",
  "classification",
  "summarization",
  "reasoning",
  "product_content",
  "support_assist",
  "analytics_explanation",
] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export type Capability = "text" | "structured_output" | "image_input" | "tool_use";
export type DataSensitivity = "public" | "internal" | "customer_data";
export type QualityTier = "economy" | "standard" | "premium";

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiTaskRequest {
  /** Caller-supplied idempotency key (unique per tenant). A replay never calls or meters again. */
  requestId: string;
  /** Which DigiTechzo feature is asking (attribution), e.g. "product_description". */
  featureKey: string;
  taskType: TaskType;
  messages: AiMessage[];
  storeId?: string | null;
  maxOutputTokens?: number;
  qualityTier?: QualityTier;
  dataSensitivity?: DataSensitivity;
  requiredCapabilities?: Capability[];
  /** Hard cost ceiling for this one request, in micro-units of the pricing currency. */
  maxCostMicros?: number;
}

export type ProviderErrorCategory = "rate_limited" | "timeout" | "transient" | "permanent" | "policy" | "malformed";

/** Providers throw this; the gateway decides retry / fallback from the category only. */
export class ProviderError extends Error {
  constructor(
    public readonly category: ProviderErrorCategory,
    message: string,
  ) {
    super(message);
  }
  get retryable(): boolean {
    return this.category === "rate_limited" || this.category === "timeout" || this.category === "transient";
  }
}

export interface ProviderRequest {
  model: string;
  messages: AiMessage[];
  maxOutputTokens: number;
  signal: AbortSignal;
}

export interface ProviderResult {
  text: string;
  /** Authoritative counts as returned by the provider. */
  inputUnits: number;
  outputUnits: number;
}

export interface ModelInfo {
  model: string;
  capabilities: Capability[];
  /** Highest tier this model is approved for (router picks the cheapest eligible). */
  tier: QualityTier;
  maxInputUnits: number;
}

export interface ProviderAdapter {
  readonly id: string;
  readonly models: ModelInfo[];
  /** Data classes this provider/tier is APPROVED to receive (data-handling review is a human gate). */
  readonly approvedSensitivity: DataSensitivity[];
  /** Extra ledger metadata for every succeeded call (e.g. { billing: "merchant_key" }). Never secrets. */
  readonly usageMetadata?: Record<string, string | number | boolean>;
  complete(req: ProviderRequest): Promise<ProviderResult>;
}

export interface AiResponse {
  requestId: string;
  traceId: string;
  provider: string;
  model: string;
  text: string;
  inputUnits: number;
  outputUnits: number;
  costEstimateMicros: number | null;
  currency: string | null;
  /** Always "estimated" until reconciled against provider billing data. */
  costBasis: "estimated";
  fallbackUsed: boolean;
}
