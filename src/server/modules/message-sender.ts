/**
 * Channel adapter boundary (Blueprint §8.3). No messaging provider is chosen yet (founder decision),
 * so the engine only talks to this interface. Production wiring defaults to
 * UnconfiguredMessageSender, which refuses truthfully instead of pretending to send.
 */
import type { Channel } from "./automation-definition";

export interface OutboundMessage {
  tenantId: string;
  storeId: string;
  channel: Channel;
  /** Normalised recipient (email / phone). */
  to: string;
  /** Approved template key. */
  template: string;
  purpose: "marketing" | "transactional";
  /** Stable per (run, step): providers must dedupe on it so a retry never double-sends. */
  idempotencyKey: string;
}

export type SendResult =
  | { ok: true; providerMessageId: string }
  | { ok: false; kind: "retryable" | "permanent" | "not_configured"; error: string };

export interface MessageSender {
  send(message: OutboundMessage): Promise<SendResult>;
}

export class UnconfiguredMessageSender implements MessageSender {
  async send(): Promise<SendResult> {
    return { ok: false, kind: "not_configured", error: "No messaging provider is connected for this workspace yet." };
  }
}

/** In-memory sender for tests and local development. Honours idempotency keys like a real provider. */
export class FakeMessageSender implements MessageSender {
  readonly sent: OutboundMessage[] = [];
  readonly attemptsByKey = new Map<string, number>();
  private readonly byKey = new Map<string, string>();
  private scripted: SendResult[] = [];

  /** Queue results returned by the next send() calls (before default success). */
  script(...results: SendResult[]): this {
    this.scripted.push(...results);
    return this;
  }

  async send(message: OutboundMessage): Promise<SendResult> {
    this.attemptsByKey.set(message.idempotencyKey, (this.attemptsByKey.get(message.idempotencyKey) ?? 0) + 1);
    const next = this.scripted.shift();
    if (next) return next;
    const existing = this.byKey.get(message.idempotencyKey);
    if (existing) return { ok: true, providerMessageId: existing };
    const id = `fake_${this.sent.length + 1}`;
    this.byKey.set(message.idempotencyKey, id);
    this.sent.push(message);
    return { ok: true, providerMessageId: id };
  }
}
