import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";

export interface ReadinessReport {
  ready: boolean;
  checks: {
    database: "ok" | "unreachable" | "timeout";
    migrations: "ok" | "behind" | "unknown";
  };
  migrations?: { applied: number; expected: number };
}

/** Number of migrations the code expects (drizzle/meta/_journal.json). */
export function expectedMigrationCount(dir = path.join(process.cwd(), "drizzle")): number | null {
  try {
    const journal = JSON.parse(readFileSync(path.join(dir, "meta", "_journal.json"), "utf8")) as { entries?: unknown[] };
    return Array.isArray(journal.entries) ? journal.entries.length : null;
  } catch {
    return null;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    t = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
}

/**
 * Readiness = the database answers within `timeoutMs` AND every migration the code ships has been applied.
 * Bounded: two tiny queries, one overall deadline. Output contains counts only, no hosts, urls or errors.
 */
export async function checkReadiness(
  db: Db,
  opts: { timeoutMs?: number; expectedMigrations?: number | null } = {},
): Promise<ReadinessReport> {
  const timeoutMs = opts.timeoutMs ?? 2000;
  const expected = opts.expectedMigrations === undefined ? expectedMigrationCount() : opts.expectedMigrations;
  try {
    const applied = await withTimeout(
      (async () => {
        await db.execute(sql`select 1`);
        try {
          const res = await db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
          const rows = (Array.isArray(res) ? res : (res as { rows: unknown[] }).rows) as { n: number }[];
          return Number(rows[0]?.n ?? 0);
        } catch {
          return null; // migrations table missing
        }
      })(),
      timeoutMs,
    );
    if (applied === null || expected === null) {
      return { ready: false, checks: { database: "ok", migrations: "unknown" } };
    }
    const ok = applied >= expected;
    return {
      ready: ok,
      checks: { database: "ok", migrations: ok ? "ok" : "behind" },
      migrations: { applied, expected },
    };
  } catch (e) {
    const timedOut = e instanceof Error && e.message === "timeout";
    return { ready: false, checks: { database: timedOut ? "timeout" : "unreachable", migrations: "unknown" } };
  }
}
