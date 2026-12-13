import { mkdirSync } from "node:fs";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const migrationsFolder = path.join(process.cwd(), "drizzle");

export interface CreateDbOptions {
  /** postgres:// connection string. When absent, an embedded PGlite database is used. */
  databaseUrl?: string;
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
    // Two processes (app + worker) can start together on a database with pending migrations. A session-level
    // advisory lock on one reserved connection makes the second wait, then find nothing left to do.
    const lock = await client.reserve();
    try {
      await lock`select pg_advisory_lock(727274001)`;
      await migrate(db, { migrationsFolder });
    } finally {
      await lock`select pg_advisory_unlock(727274001)`.catch(() => undefined);
      lock.release();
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
