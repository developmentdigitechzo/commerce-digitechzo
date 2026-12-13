import type { AiTaskRequest, Capability, DataSensitivity, ProviderAdapter, QualityTier, TaskType } from "./types";

const TIER_RANK: Record<QualityTier, number> = { economy: 0, standard: 1, premium: 2 };

export interface Candidate {
  provider: ProviderAdapter;
  model: string;
}

/** Versioned, configuration-driven routing: an ordered provider preference per task type. */
export interface RoutingConfig {
  version: string;
  /** Provider ids in preference order, per task. `default` applies when a task has no entry. */
  preferences: Partial<Record<TaskType | "default", string[]>>;
  /** Maximum number of providers tried after the first (bounded fallback). */
  maxFallbacks: number;
}

/**
 * Picks eligible provider/model pairs. Eligibility = provider enabled + circuit closed +
 * data sensitivity approved + every required capability + quality tier + input fits.
 * Returns an ordered, bounded list: [primary, ...fallbacks]. Never fans out in parallel.
 */
export function selectCandidates(
  req: AiTaskRequest,
  providers: Map<string, ProviderAdapter>,
  config: RoutingConfig,
  isAvailable: (providerId: string) => boolean,
  estimatedInputUnits: number,
): Candidate[] {
  const order = config.preferences[req.taskType] ?? config.preferences.default ?? [...providers.keys()];
  const needed: Capability[] = ["text", ...(req.requiredCapabilities ?? [])];
  const want = TIER_RANK[req.qualityTier ?? "standard"];
  // Unlabelled data is treated as the strictest class.
  const sensitivity: DataSensitivity = req.dataSensitivity ?? "customer_data";

  const out: Candidate[] = [];
  for (const id of order) {
    const provider = providers.get(id);
    if (!provider || !isAvailable(id)) continue;
    if (!provider.approvedSensitivity.includes(sensitivity)) continue;
    const eligible = provider.models
      .filter(
        (m) =>
          needed.every((c) => m.capabilities.includes(c)) &&
          TIER_RANK[m.tier] >= want &&
          m.maxInputUnits >= estimatedInputUnits,
      )
      .sort((a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier]); // cheapest adequate tier first
    const best = eligible[0];
    if (best) out.push({ provider, model: best.model });
  }
  return out.slice(0, 1 + config.maxFallbacks);
}

/** Opens after `threshold` consecutive failures; half-opens after `cooldownMs`. Also an emergency kill switch. */
export class CircuitBreaker {
  private failures = new Map<string, number>();
  private openedAt = new Map<string, number>();
  private disabled = new Set<string>();

  constructor(
    private readonly threshold = 5,
    private readonly cooldownMs = 60_000,
  ) {}

  disable(id: string) {
    this.disabled.add(id);
  }
  enable(id: string) {
    this.disabled.delete(id);
    this.failures.delete(id);
    this.openedAt.delete(id);
  }
  isAvailable(id: string, now = Date.now()): boolean {
    if (this.disabled.has(id)) return false;
    const opened = this.openedAt.get(id);
    if (opened === undefined) return true;
    if (now - opened < this.cooldownMs) return false;
    // Half-open: let exactly one probe through per cooldown window by re-arming the timer.
    this.openedAt.set(id, now);
    return true;
  }
  recordSuccess(id: string) {
    this.failures.delete(id);
    this.openedAt.delete(id);
  }
  recordFailure(id: string, now = Date.now()) {
    const n = (this.failures.get(id) ?? 0) + 1;
    this.failures.set(id, n);
    if (n >= this.threshold) this.openedAt.set(id, now);
  }
}
