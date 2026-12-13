import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { consentRecords, type ConsentRecord } from "@/server/db/schema";
import { sha256 } from "@/server/security/crypto";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { CHANNELS, normalizeContact, type Channel } from "./automation-definition";
import { DomainError } from "./errors";
import { getStore } from "./stores";
import { zodFieldErrors } from "./validation";

export const consentInputSchema = z.object({
  contact: z.string().trim().min(1).max(254),
  channel: z.enum(CHANNELS),
  purpose: z.enum(["marketing", "transactional"]).default("marketing"),
  status: z.enum(["granted", "revoked"]),
  source: z.string().trim().min(1).max(80),
});
export type ConsentInput = z.input<typeof consentInputSchema>;

/** Appends a consent row (never updates). Internal: callers must have authorised/validated tenant+store. */
export async function appendConsent(
  db: Db,
  p: {
    tenantId: string;
    storeId: string;
    contact: string;
    channel: Channel;
    purpose: "marketing" | "transactional";
    status: "granted" | "revoked";
    source: string;
    recordedByUserId?: string | null;
    now?: Date;
  },
): Promise<ConsentRecord> {
  const [row] = await db
    .insert(consentRecords)
    .values({
      tenantId: p.tenantId,
      storeId: p.storeId,
      contact: p.contact,
      channel: p.channel,
      purpose: p.purpose,
      status: p.status,
      source: p.source,
      recordedByUserId: p.recordedByUserId ?? null,
      ...(p.now ? { recordedAt: p.now } : {}),
    })
    .returning();
  return row!;
}

/** Current status: the latest row wins. Absent history means NO consent (never assumed). */
export async function currentConsent(
  db: Db,
  p: { tenantId: string; storeId: string; contact: string; channel: Channel; purpose: string },
): Promise<"granted" | "revoked" | "none"> {
  const [row] = await db
    .select({ status: consentRecords.status })
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.tenantId, p.tenantId),
        eq(consentRecords.storeId, p.storeId),
        eq(consentRecords.contact, p.contact),
        eq(consentRecords.channel, p.channel),
        eq(consentRecords.purpose, p.purpose),
      ),
    )
    .orderBy(desc(consentRecords.seq))
    .limit(1);
  return row?.status ?? "none";
}

export async function recordConsent(db: Db, ctx: TenantContext, storeId: string, input: ConsentInput) {
  authorize(ctx, "automation.manage");
  const parsed = consentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  }
  const contact = normalizeContact(parsed.data.channel, parsed.data.contact);
  if (!contact) {
    throw new DomainError("validation", "Enter a valid contact for this channel.", { contact: "Invalid contact for this channel." });
  }
  await getStore(db, ctx, storeId);
  return db.transaction(async (tx) => {
    const row = await appendConsent(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      contact,
      channel: parsed.data.channel,
      purpose: parsed.data.purpose,
      status: parsed.data.status,
      source: parsed.data.source,
      recordedByUserId: ctx.userId,
    });
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: `consent.${parsed.data.status}`,
      targetType: "consent",
      targetId: row.id,
      // No raw contact in the audit log: a short hash is enough to correlate.
      summary: { channel: parsed.data.channel, purpose: parsed.data.purpose, contactRef: sha256(contact).slice(0, 10) },
      isSensitive: true,
    });
    return row;
  });
}

/** Full append-only history for one contact (oldest first). */
export async function listConsentHistory(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  p: { contact: string; channel: Channel },
): Promise<ConsentRecord[]> {
  authorize(ctx, "automation.read");
  await getStore(db, ctx, storeId);
  const contact = normalizeContact(p.channel, p.contact);
  if (!contact) return [];
  return db
    .select()
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.tenantId, ctx.tenantId),
        eq(consentRecords.storeId, storeId),
        eq(consentRecords.contact, contact),
        eq(consentRecords.channel, p.channel),
      ),
    )
    .orderBy(asc(consentRecords.seq));
}
