import type { Db } from "@/server/db/factory";
import { auditLogs } from "@/server/db/schema";

export interface AuditEntry {
  tenantId: string | null;
  storeId?: string | null;
  actorType: "user" | "api_key" | "system";
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  /** Safe summary only — never secrets or full personal data. */
  summary?: Record<string, unknown>;
  traceId?: string;
  isSensitive?: boolean;
}

type Executor = Pick<Db, "insert">;

export async function recordAudit(db: Executor, entry: AuditEntry): Promise<void> {
  await db.insert(auditLogs).values({
    tenantId: entry.tenantId,
    storeId: entry.storeId ?? null,
    actorType: entry.actorType,
    actorId: entry.actorId ?? null,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    summary: entry.summary,
    traceId: entry.traceId,
    isSensitive: entry.isSensitive ?? false,
  });
}
