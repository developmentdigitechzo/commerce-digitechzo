import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/**
 * drizzle turns off postgres-js date serialisation (typed columns are already strings by then), so a Date bound
 * directly inside a raw sql`...` fragment would throw on a real server while working on PGlite. Timestamp OIDs:
 * 1082 date, 1114 timestamp, 1184 timestamptz. Strings pass through untouched.
 */
function acceptDates(client: { options: { serializers: Record<number, unknown> } }): void {
  for (const oid of [1082, 1114, 1184]) client.options.serializers[oid] = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
}

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const migrationsFolder = path.join(process.cwd(), "drizzle");

/** Longest a starting process waits for another one that is migrating; it then fails and the next request tries again. */
const LOCK_WAIT = "20s";

/** Time stamp of the newest migration shipped with this build (the value drizzle records when it applies one). */
function newestMigration(): number {
  const journal = JSON.parse(readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8")) as { entries: { when: number }[] };
  return Math.max(...journal.entries.map((e) => e.when));
}

export interface CreateDbOptions {
  /** postgres:// connection string. When absent, an embedded PGlite database is used. */
  databaseUrl?: string;
  /**
   * Optional direct (non-pooled) URL used ONLY to run migrations. Needed behind a transaction-mode pooler
   * (e.g. Neon/pgbouncer), where a session-level advisory lock is not reliable. Falls back to databaseUrl.
   */
  migrationUrl?: string;
  /** Directory for embedded PGlite data. `memory://` (or undefined) keeps it in memory. */
  pgliteDir?: string;
}

/** Creates a database handle and applies pending migrations. Used by the app and by tests. */
export async function createDb(opts: CreateDbOptions = {}): Promise<Db> {
  if (opts.databaseUrl) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    // Conservative pool: the target host is small (see cost directive).
    const client = postgres(opts.databaseUrl, { max: 5, idle_timeout: 30, prepare: false });
    const db = drizzle(client, { schema });
    acceptDates(client);
    // Hosted functions start often: one cheap read replaces the lock and the migration run when nothing is pending.
    const applied = await client`select max(created_at)::text as at from drizzle.__drizzle_migrations`.then(
      (rows) => Number(rows[0]?.at ?? 0),
      () => 0, // no table yet (new database) or no answer: take the full path, which reports real errors
    );
    if (applied >= newestMigration()) return db as unknown as Db;
    // Migrations use a direct connection when one is given (a pooler can drop session state between statements).
    const separate = Boolean(opts.migrationUrl && opts.migrationUrl !== opts.databaseUrl);
    const mClient = separate ? postgres(opts.migrationUrl!, { max: 2, idle_timeout: 5, prepare: false }) : client;
    const mDb = separate ? drizzle(mClient, { schema }) : db;
    // Two processes (app + worker) can start together on a database with pending migrations. A session-level
    // advisory lock on one reserved connection makes the second wait, then find nothing left to do.
    let lock: Awaited<ReturnType<typeof mClient.reserve>> | null = null;
    try {
      lock = await mClient.reserve();
      await lock`select set_config('lock_timeout', ${LOCK_WAIT}, false)`;
      await lock`select pg_advisory_lock(727274001)`;
      await migrate(mDb, { migrationsFolder });
    } finally {
      if (lock) {
        await lock`select pg_advisory_unlock(727274001)`.catch(() => undefined);
        await lock`select set_config('lock_timeout', '0', false)`.catch(() => undefined);
        lock.release();
      }
      if (separate) await mClient.end({ timeout: 5 }).catch(() => undefined);
    }
    return db as unknown as Db;
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const onDisk = opts.pgliteDir && opts.pgliteDir !== "memory://";
  if (onDisk) mkdirSync(path.dirname(path.resolve(opts.pgliteDir!)), { recursive: true });
  const client = onDisk ? new PGlite(opts.pgliteDir) : new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as Db;
}
