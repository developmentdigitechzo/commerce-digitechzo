/**
 * Opt-in (real server): a starting process must not wait for the migration lock when nothing is pending.
 *   TEST_DATABASE_URL=postgres://user@host:5432/emptydb npx vitest run tests/integration/db-start-postgres.test.ts
 */
import postgres from "postgres";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/factory";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("database start-up on real Postgres", () => {
  it("migrates an empty database from two processes at once, then starts without the lock", async () => {
    const [a] = await Promise.all([createDb({ databaseUrl: url }), createDb({ databaseUrl: url, migrationUrl: `${url}?application_name=direct` })]);
    const tables = await a.execute(sql`select to_regclass('public.stores')::text as t`);
    expect((tables as unknown as { t: string }[])[0]!.t).toBe("stores");

    // Another (frozen) process keeps the lock: a normal start still opens at once.
    const other = postgres(url!, { max: 1 });
    try {
      await other`select pg_advisory_lock(727274001)`;
      const t0 = Date.now();
      const db = await createDb({ databaseUrl: url });
      await db.execute(sql`select 1`);
      expect(Date.now() - t0).toBeLessThan(3000);
    } finally {
      await other.end();
    }
  }, 60_000);
});
