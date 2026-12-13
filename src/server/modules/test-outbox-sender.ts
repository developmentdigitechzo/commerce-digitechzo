/**
 * Test outbox sender: records the message in `test_outbox_messages` and nothing else. No provider is
 * contacted and NOTHING IS DELIVERED to anyone (no live messaging provider exists yet; founder
 * decision pending). Idempotent on (tenant, store, idempotencyKey) exactly like a real provider must be,
 * so a retry after a timeout or a reclaimed lease never creates a second record.
 *
 * Opt in with MESSAGE_SENDER=test_outbox. The default stays UnconfiguredMessageSender, which refuses
 * truthfully ("needs attention") instead of pretending.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { testOutboxMessages } from "@/server/db/schema";
import { UnconfiguredMessageSender, type MessageSender, type OutboundMessage, type SendResult } from "./message-sender";

export const TEST_OUTBOX_ID_PREFIX = "outbox_";

/** a***@example.com / +91*****1234: enough to recognise a synthetic recipient, never the full address. */
export function maskRecipient(to: string): string {
  const at = to.indexOf("@");
  if (at > 0) return `${to[0]}***${to.slice(at)}`;
  return to.length > 4 ? `${to.slice(0, 3)}*****${to.slice(-2)}` : "***";
}

export class TestOutboxSender implements MessageSender {
  constructor(private readonly db: Db) {}

  async send(m: OutboundMessage): Promise<SendResult> {
    const inserted = await this.db
      .insert(testOutboxMessages)
      .values({
        tenantId: m.tenantId,
        storeId: m.storeId,
        idempotencyKey: m.idempotencyKey,
        channel: m.channel,
        recipientMasked: maskRecipient(m.to),
        template: m.template,
        purpose: m.purpose,
      })
      .onConflictDoNothing({ target: [testOutboxMessages.tenantId, testOutboxMessages.storeId, testOutboxMessages.idempotencyKey] })
      .returning({ id: testOutboxMessages.id });
    if (inserted[0]) return { ok: true, providerMessageId: `${TEST_OUTBOX_ID_PREFIX}${inserted[0].id}` };
    const [existing] = await this.db
      .select({ id: testOutboxMessages.id })
      .from(testOutboxMessages)
      .where(
        and(
          eq(testOutboxMessages.tenantId, m.tenantId),
          eq(testOutboxMessages.storeId, m.storeId),
          eq(testOutboxMessages.idempotencyKey, m.idempotencyKey),
        ),
      )
      .limit(1);
    return existing
      ? { ok: true, providerMessageId: `${TEST_OUTBOX_ID_PREFIX}${existing.id}` }
      : { ok: false, kind: "retryable", error: "The test outbox could not record the message." };
  }
}

/** Sender used by the worker entrypoints, chosen explicitly by environment (never implicitly "live"). */
export function senderFromEnv(db: Db, env: Record<string, string | undefined> = process.env): MessageSender {
  return env.MESSAGE_SENDER === "test_outbox" ? new TestOutboxSender(db) : new UnconfiguredMessageSender();
}
