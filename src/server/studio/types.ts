/** Provider-neutral contracts of the Product Studio. Product code depends only on these. */
import type { ProviderErrorCategory } from "@/server/ai/types";

export interface StudioDirection {
  key: string;
  label: string;
  description: string;
  /** Instruction for an AI image provider. Local enhancements have none. */
  prompt?: string;
  /** True = send `prompt` as it is, without the product-photo accuracy preamble (try-on has its own rules). */
  rawPrompt?: boolean;
}

export interface StudioImageInput {
  bytes: Buffer;
  mime: "image/webp" | "image/jpeg" | "image/png";
}

export interface StudioImageRequest {
  /** The merchant's photo (already validated, upright, metadata-free). */
  source: StudioImageInput;
  /** Extra reference pictures (try-on: the shopper's photo). Never stored by the provider adapter. */
  references?: StudioImageInput[];
  direction: StudioDirection;
  signal: AbortSignal;
}

export interface StudioImageResult {
  image: Buffer;
  model: string | null;
  /** Token counts when the provider reports them; 0 otherwise. */
  inputUnits: number;
  outputUnits: number;
}

export interface ImageStudioProvider {
  readonly id: string;
  /** "local" = deterministic edits on this server, no AI. "ai" = a generative model. */
  readonly kind: "local" | "ai";
  readonly model: string | null;
  generate(req: StudioImageRequest): Promise<StudioImageResult>;
}

/** Thrown by adapters. Carries a category only: never provider text, prompts, keys or image data. */
export class StudioProviderError extends Error {
  constructor(
    public readonly category: ProviderErrorCategory,
    /** Units the provider reported although it returned no usable picture: the call was billed. */
    public readonly billed?: { model: string; inputUnits: number; outputUnits: number },
  ) {
    super(`studio provider error: ${category}`);
  }
  get retryable(): boolean {
    return this.category === "rate_limited" || this.category === "timeout" || this.category === "transient";
  }
}

/** Shown wherever an AI result appears. */
export const AI_RESULT_LABEL = "AI generated";
export const LOCAL_RESULT_LABEL = "Enhanced";

/**
 * Product accuracy rule, prepended to every AI direction. A model cannot guarantee it, which is why the
 * original is always shown next to the result and the merchant must choose before anything is saved.
 */
export const PRODUCT_ACCURACY_INSTRUCTION =
  "Keep the product in the photo exactly as it is: do not change its shape, colour, pattern, text, logo, proportions or material. " +
  "Only change the background, surface, lighting and composition around it. Do not add text, watermarks, prices, badges or other products.";
