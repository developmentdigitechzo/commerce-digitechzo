import { ProviderError, type ModelInfo, type ProviderAdapter, type ProviderRequest, type ProviderResult } from "../types";

export type FakeStep = { ok: string } | { error: ConstructorParameters<typeof ProviderError> } | { hang: true };

/**
 * Deterministic in-memory provider for tests and local development. It makes NO network
 * calls and costs nothing. Behaviour is scripted per call; when the script runs out it echoes.
 */
export class FakeProvider implements ProviderAdapter {
  readonly models: ModelInfo[];
  calls: ProviderRequest[] = [];
  private script: FakeStep[];

  constructor(
    readonly id: string,
    opts: {
      models?: ModelInfo[];
      script?: FakeStep[];
      approvedSensitivity?: ProviderAdapter["approvedSensitivity"];
    } = {},
  ) {
    this.models = opts.models ?? [
      { model: `${id}-small`, capabilities: ["text"], tier: "economy", maxInputUnits: 8000 },
      { model: `${id}-large`, capabilities: ["text", "structured_output"], tier: "premium", maxInputUnits: 32000 },
    ];
    this.script = [...(opts.script ?? [])];
    this.approvedSensitivity = opts.approvedSensitivity ?? ["public", "internal", "customer_data"];
  }
  readonly approvedSensitivity: ProviderAdapter["approvedSensitivity"];

  async complete(req: ProviderRequest): Promise<ProviderResult> {
    this.calls.push(req);
    const step = this.script.shift();
    if (step && "error" in step) throw new ProviderError(...step.error);
    if (step && "hang" in step) {
      await new Promise<never>((_, reject) => {
        req.signal.addEventListener("abort", () => reject(new ProviderError("timeout", "aborted")));
      });
    }
    const text = step && "ok" in step ? step.ok : `echo:${req.messages.at(-1)?.content ?? ""}`;
    const inputUnits = Math.ceil(req.messages.reduce((n, m) => n + m.content.length, 0) / 4);
    return { text, inputUnits, outputUnits: Math.max(1, Math.ceil(text.length / 4)) };
  }
}
