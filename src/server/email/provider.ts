import { logger } from "@/server/logging";
import type { EmailProvider, EmailSendResult, RenderedEmail } from "./types";

type Env = Record<string, string | undefined>;

/**
 * The fake provider delivers nothing to anyone. Same pattern as the fake payment provider:
 * never in production unless ALLOW_FAKE_EMAIL=true is set on purpose (demo / browser tests only).
 */
export function fakeEmailAvailable(env: Env = process.env): boolean {
  if (env.NODE_ENV === "production") return env.ALLOW_FAKE_EMAIL === "true";
  return true;
}

/** Records the message for the developer inbox and writes ONE log line without recipient, subject or body. */
export class FakeEmailProvider implements EmailProvider {
  readonly id = "fake";
  async send(message: RenderedEmail): Promise<EmailSendResult> {
    if (!fakeEmailAvailable()) return { ok: false, kind: "not_configured", error: "fake_provider_not_allowed" };
    logger.info("fake email provider recorded a message (nothing was delivered)", {
      outboxId: message.outboxId,
      templateId: message.templateId,
    });
    return {
      ok: true,
      providerMessageId: `fake_${message.outboxId}`,
      devPreview: `To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}`,
    };
  }
}

/** Used when no provider is connected: refuses truthfully instead of pretending to send. */
export class UnconfiguredEmailProvider implements EmailProvider {
  readonly id = "none";
  async send(): Promise<EmailSendResult> {
    return { ok: false, kind: "not_configured", error: "no_email_provider_connected" };
  }
}

export type EmailDeliveryState = "fake" | "not_configured";

/**
 * EMAIL_PROVIDER: empty or "fake". Empty means the fake provider outside production and NO provider in production.
 * "fake" in production works only together with ALLOW_FAKE_EMAIL=true. Real providers will be added here after D-04.
 */
export function emailDeliveryState(env: Env = process.env): EmailDeliveryState {
  const wanted = (env.EMAIL_PROVIDER ?? "").trim().toLowerCase();
  if (wanted === "" || wanted === "fake") {
    const production = env.NODE_ENV === "production";
    if (wanted === "" && production) return "not_configured";
    return fakeEmailAvailable(env) ? "fake" : "not_configured";
  }
  return "not_configured"; // unknown provider name: refuse rather than guess
}

const fake = new FakeEmailProvider();
const none = new UnconfiguredEmailProvider();

export function resolveEmailProvider(env: Env = process.env): EmailProvider {
  return emailDeliveryState(env) === "fake" ? fake : none;
}

/** Developer inbox (read the latest message). Needs the fake provider; in production it also needs an explicit switch. */
export function devMailInboxEnabled(env: Env = process.env): boolean {
  if (emailDeliveryState(env) !== "fake") return false;
  if (env.NODE_ENV === "production") return env.ALLOW_DEV_MAIL_INBOX === "true";
  return true;
}
