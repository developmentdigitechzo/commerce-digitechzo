import "server-only";
import path from "node:path";
import { createDb, type Db } from "./factory";

/**
 * Process-wide database handle.
 *
 * - DATABASE_URL empty  → embedded PostgreSQL (PGlite) persisted in PGLITE_DIR (default ./.data/pglite).
 *   Zero-cost, zero-service local/POC mode.
 * - DATABASE_URL set    → any PostgreSQL server (Supabase, managed Postgres, VPS).
 *
 * Migrations run once per process on first use. Cached on globalThis so dev hot-reload
 * does not open a second embedded database on the same directory.
 */
const globalForDb = globalThis as unknown as { __dtzDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!globalForDb.__dtzDb) {
    globalForDb.__dtzDb = createDb({
      databaseUrl: process.env.DATABASE_URL || undefined,
      migrationUrl: process.env.DATABASE_URL_UNPOOLED || undefined,
      pgliteDir: process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pglite"),
    }).catch((err) => {
      globalForDb.__dtzDb = undefined;
      throw err;
    });
  }
  return globalForDb.__dtzDb;
}
