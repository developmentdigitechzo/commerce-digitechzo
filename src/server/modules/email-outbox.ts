/**
 * Transactional email outbox (DB-backed queue, no new infrastructure).
 *
 * Truthful statuses: queued (waiting: first send, a retry, or no provider connected yet) -> sent | failed |
 * needs_attention. "sent" means the provider ACCEPTED the message (the fake provider accepts and delivers nothing;
 * its rows carry provider = "fake"). Nothing here claims delivery or opening.
 *
 * Secrets: one-time tokens are stored only as hashes in their own tables. The outbox row must hold the link until
 * the message leaves, so secret variables live there only while the message is queued and are replaced with
 * "[removed]" the moment it reaches a final state. Logs carry ids and template names, never links or bodies.
 *
 * Bounds: batch size, per-send timeout, 5 attempts with exponential backoff, expiry of messages whose link has
 * already lapsed. Idempotency: one row per caller-supplied key.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { emailOutbox, type EmailStatus } from "@/server/db/schema";
import { emailTemplates, isTemplateId, type EmailTemplateId, type EmailVariables } from "@/server/email/templates";
import { resolveEmailProvider } from "@/server/email/provider";
import type { EmailProvider, EmailSendResult } from "@/server/email/types";
import { logger } from "@/server/logging";
import { DomainError } from "./errors";
import { zodFieldErrors } from "./validation";

export const OUTBOX_DEFAULTS = {
  batch: 20,
  batchCap: 100,
  leaseMs: 60_000,
  sendTimeoutMs: 10_000,
  backoffBaseMs: 30_000,
  backoffCapMs: 60 * 60_000,
  notConfiguredRetryMs: 15 * 60_000,
  maxAttempts: 5,
} as const;

type Executor = Pick<Db, "insert" | "select">;
const REMOVED = "[removed]";
/** Practical single-address rule: no whitespace, angle brackets, commas or quotes. */
const EMAIL_RE = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/;

export interface EnqueueInput<T extends EmailTemplateId> {
  idempotencyKey: string;
  templateId: T;
  to: string;
  variables: EmailVariables<T>;
  tenantId?: string | null;
}

export interface Enqueued {
  id: string;
  /** True when the key already existed: nothing new was queued. */
  deduped: boolean;
}

export async function enqueueEmail<T extends EmailTemplateId>(db: Executor, input: EnqueueInput<T>, now = new Date()): Promise<Enqueued> {
  if (!isTemplateId(input.templateId)) throw new DomainError("validation", "Unknown email template.");
  const key = input.idempotencyKey.trim();
  if (key.length < 8 || key.length > 200) throw new DomainError("validation", "Invalid idempotency key.");
  const to = input.to.trim().toLowerCase();
  if (to.length > 254 || !EMAIL_RE.test(to)) throw new DomainError("validation", "Invalid recipient address.", { email: "Enter a valid email address." });
  const def = emailTemplates[input.templateId];
  const parsed = (def.vars as import("zod").ZodType).safeParse(input.variables);
  if (!parsed.success) throw new DomainError("validation", "Invalid email content.", zodFieldErrors(parsed.error));

  const [row] = await db
    .insert(emailOutbox)
    .values({
      tenantId: input.tenantId ?? null,
      idempotencyKey: key,
      templateId: input.templateId,
      toEmail: to,
      variables: parsed.data as Record<string, string>,
      maxAttempts: OUTBOX_DEFAULTS.maxAttempts,
      nextAttemptAt: now,
      expiresAt: new Date(now.getTime() + def.ttlMs),
    })
    .onConflictDoNothing({ target: emailOutbox.idempotencyKey })
    .returning({ id: emailOutbox.id });
  if (row) return { id: row.id, deduped: false };
  const [existing] = await db.select({ id: emailOutbox.id }).from(emailOutbox).where(eq(emailOutbox.idempotencyKey, key)).limit(1);
  if (!existing) throw new DomainError("conflict", "Could not queue the email. Try again.");
  return { id: existing.id, deduped: true };
}

function scrubbed(templateId: string, variables: Record<string, string>): Record<string, string> {
  if (!isTemplateId(templateId)) return {};
  const out = { ...variables };
  for (const k of emailTemplates[templateId].secretVariables as readonly string[]) if (k in out) out[k] = REMOVED;
  return out;
}

/** Safe, bounded machine code from a provider message (never stored verbatim: it could echo an address). */
function errorCode(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_.:-]+/g, "_").slice(0, 80) || "error";
}

export function backoffMs(attempt: number, base: number = OUTBOX_DEFAULTS.backoffBaseMs, cap: number = OUTBOX_DEFAULTS.backoffCapMs): number {
  return Math.min(cap, base * 2 ** Math.max(0, attempt - 1));
}

export interface DrainOptions {
  provider?: EmailProvider;
  limit?: number;
  now?: Date;
  leaseMs?: number;
  sendTimeoutMs?: number;
  backoffBaseMs?: number;
  shouldStop?: () => boolean;
}

export interface DrainSummary {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  needsAttention: number;
  /** Provider not connected: left queued, attempt not consumed. */
  deferred: number;
}

interface Claimed {
  id: string;
  template_id: string;
  to_email: string;
  variables: Record<string, string>;
  attempts: number;
  max_attempts: number;
  expires_at: string | Date;
}

function rowsOf<T>(res: unknown): T[] {
  return (Array.isArray(res) ? res : ((res as { rows?: T[] }).rows ?? [])) as T[];
}
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("send_timeout")), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** One bounded pass. Safe to call from several processes: rows are claimed with FOR UPDATE SKIP LOCKED plus a lease. */
export async function drainEmailOutbox(db: Db, opts: DrainOptions = {}): Promise<DrainSummary> {
  const now = opts.now ?? new Date();
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? OUTBOX_DEFAULTS.batch), 1), OUTBOX_DEFAULTS.batchCap);
  const leaseMs = opts.leaseMs ?? OUTBOX_DEFAULTS.leaseMs;
  const provider = opts.provider ?? resolveEmailProvider();
  const summary: DrainSummary = { claimed: 0, sent: 0, retried: 0, failed: 0, needsAttention: 0, deferred: 0 };

  // A lease that expired on the LAST attempt (crash or timeout) would otherwise stay queued forever with its
  // secret link still stored. Mark it for attention and drop the variables.
  await db.execute(sql`
    UPDATE email_outbox
    SET status = 'needs_attention', variables = '{}'::jsonb, locked_until = NULL,
        last_error = COALESCE(last_error, 'lease_expired_on_last_attempt'), updated_at = ${ts(now)}
    WHERE status = 'queued' AND attempts >= max_attempts AND locked_until IS NOT NULL AND locked_until < ${ts(now)}`);

  const claimed = rowsOf<Claimed>(
    await db.execute(sql`
      UPDATE email_outbox o
      SET attempts = o.attempts + 1,
          locked_until = ${ts(new Date(now.getTime() + leaseMs))},
          updated_at = ${ts(now)}
      WHERE o.id IN (
        SELECT s.id FROM email_outbox s
        WHERE s.status = 'queued'
          AND s.attempts < s.max_attempts
          AND s.next_attempt_at <= ${ts(now)}
          AND (s.locked_until IS NULL OR s.locked_until < ${ts(now)})
        ORDER BY s.next_attempt_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED)
      RETURNING o.id, o.template_id, o.to_email, o.variables, o.attempts, o.max_attempts, o.expires_at`),
  );
  summary.claimed = claimed.length;

  for (const row of claimed) {
    if (opts.shouldStop?.()) {
      // Give the unprocessed claim back untouched (attempt not consumed).
      await db
        .update(emailOutbox)
        .set({ attempts: row.attempts - 1, lockedUntil: null })
        .where(and(eq(emailOutbox.id, row.id), eq(emailOutbox.attempts, row.attempts), eq(emailOutbox.status, "queued")));
      continue;
    }
    const guard = and(eq(emailOutbox.id, row.id), eq(emailOutbox.status, "queued"), eq(emailOutbox.attempts, row.attempts));
    const finalize = async (status: EmailStatus, extra: Partial<typeof emailOutbox.$inferInsert>) => {
      await db
        .update(emailOutbox)
        .set({ status, lockedUntil: null, variables: scrubbed(row.template_id, row.variables), updatedAt: new Date(), ...extra })
        .where(guard);
    };

    if (new Date(row.expires_at).getTime() <= now.getTime()) {
      await finalize("failed", { lastError: "expired_before_send" });
      summary.failed++;
      continue;
    }
    if (!isTemplateId(row.template_id)) {
      await finalize("failed", { lastError: "unknown_template" });
      summary.failed++;
      continue;
    }
    const def = emailTemplates[row.template_id];
    const parsed = (def.vars as import("zod").ZodType).safeParse(row.variables);
    if (!parsed.success) {
      await finalize("failed", { lastError: "invalid_variables" });
      summary.failed++;
      continue;
    }
    const rendered = (def.render as (v: unknown) => { subject: string; text: string })(parsed.data);

    let result: EmailSendResult;
    try {
      result = await withTimeout(
        provider.send({ to: row.to_email, subject: rendered.subject, text: rendered.text, templateId: row.template_id, outboxId: row.id }),
        opts.sendTimeoutMs ?? OUTBOX_DEFAULTS.sendTimeoutMs,
      );
    } catch (e) {
      result = { ok: false, kind: "retryable", error: e instanceof Error && e.message === "send_timeout" ? "send_timeout" : "send_exception" };
    }

    if (result.ok) {
      await finalize("sent", {
        sentAt: new Date(),
        provider: provider.id,
        providerMessageId: result.providerMessageId.slice(0, 200),
        devPreview: provider.id === "fake" ? (result.devPreview ?? null) : null,
        lastError: null,
      });
      summary.sent++;
    } else if (result.kind === "not_configured") {
      await db
        .update(emailOutbox)
        .set({
          attempts: row.attempts - 1,
          lockedUntil: null,
          nextAttemptAt: new Date(now.getTime() + OUTBOX_DEFAULTS.notConfiguredRetryMs),
          lastError: errorCode(result.error),
          updatedAt: new Date(),
        })
        .where(guard);
      summary.deferred++;
    } else if (result.kind === "permanent") {
      await finalize("failed", { provider: provider.id, lastError: errorCode(result.error) });
      summary.failed++;
    } else if (row.attempts >= row.max_attempts) {
      await finalize("needs_attention", { provider: provider.id, lastError: errorCode(result.error) });
      summary.needsAttention++;
    } else {
      await db
        .update(emailOutbox)
        .set({
          lockedUntil: null,
          nextAttemptAt: new Date(now.getTime() + backoffMs(row.attempts, opts.backoffBaseMs)),
          lastError: errorCode(result.error),
          provider: provider.id,
          updatedAt: new Date(),
        })
        .where(guard);
      summary.retried++;
    }
  }
  return summary;
}

/** Best-effort immediate send right after queueing. Never throws: the worker retries anything left behind. */
export async function kickEmailOutbox(db: Db, limit = 5): Promise<void> {
  try {
    await drainEmailOutbox(db, { limit });
  } catch (e) {
    logger.warn("email outbox kick failed", { error: e });
  }
}

export interface DevMail {
  id: string;
  templateId: string;
  status: EmailStatus;
  createdAt: Date;
  /** Null until the fake provider has accepted the message. */
  preview: string | null;
}

/** Developer inbox: latest message to an address that the FAKE provider handled. The caller must gate on devMailInboxEnabled(). */
export async function latestDevMail(db: Db, to: string, templateId?: string): Promise<DevMail | null> {
  const addr = to.trim().toLowerCase().slice(0, 254);
  const [row] = await db
    .select({ id: emailOutbox.id, templateId: emailOutbox.templateId, status: emailOutbox.status, createdAt: emailOutbox.createdAt, preview: emailOutbox.devPreview })
    .from(emailOutbox)
    .where(and(eq(emailOutbox.toEmail, addr), templateId ? eq(emailOutbox.templateId, templateId) : undefined))
    .orderBy(desc(emailOutbox.createdAt))
    .limit(1);
  return row ?? null;
}

/** Delivery label for the inviter's list. */
export function deliveryLabel(status: EmailStatus | null, provider: string | null): { tone: "success" | "warning" | "danger" | "info"; text: string } {
  if (!status) return { tone: "info", text: "Not emailed. Share the link yourself; Resend gives a fresh one" };
  if (status === "sent") return provider === "fake" ? { tone: "info", text: "Test mode: saved to the developer inbox, not delivered" } : { tone: "success", text: "Email accepted by the mail service" };
  if (status === "queued") return { tone: "warning", text: "Email waiting to be sent" };
  if (status === "needs_attention") return { tone: "danger", text: "Email could not be sent. Copy a fresh link with Resend" };
  return { tone: "danger", text: "Email failed. Resend to try again" };
}
