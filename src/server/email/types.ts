/**
 * Email provider boundary. No real provider is connected yet (founder decision D-04: which provider,
 * cost and data handling). Everything above this interface works against it, so connecting one later is
 * a new class, not a rewrite. Plain text only: no HTML is built from user input anywhere.
 */
export interface RenderedEmail {
  to: string;
  subject: string;
  text: string;
  templateId: string;
  /** The outbox row id; a real provider must dedupe on it so a retry never double-sends. */
  outboxId: string;
}

export type EmailSendResult =
  | { ok: true; providerMessageId: string; /** Only the fake provider sets this (developer inbox). */ devPreview?: string }
  | { ok: false; kind: "retryable" | "permanent" | "not_configured"; error: string };

export interface EmailProvider {
  readonly id: string;
  send(message: RenderedEmail): Promise<EmailSendResult>;
}
