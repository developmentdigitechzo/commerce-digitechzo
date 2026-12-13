import { sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { sha256 } from "./crypto";

/**
 * Postgres-backed token bucket for multi-instance deployments (BL-PLT-07).
 *
 * One atomic `INSERT ... ON CONFLICT DO UPDATE` per call: the row lock serialises concurrent callers
 * (in any number of processes) on the same key, so the bucket can never be over-spent. Cost per call is
 * one primary-key upsert; storage is bounded by opportunistic pruning (every ~64th call removes at most
 * 500 buckets that are already full again, which is indistinguishable from "no bucket").
 */

const MAX_KEY = 120;
const PRUNE_EVERY = 64;
const PRUNE_BATCH = 500;

let calls = 0;

function bucketKey(name: string, key: string): string {
  const k = key.length > MAX_KEY ? `h:${sha256(key)}` : key;
  return `${name}:${k}`;
}

export interface DbBucketSpec {
  name: string;
  capacity: number;
  refillPerSecond: number;
}

/** Returns true when the request is allowed. Throws on database failure (caller decides the fallback). */
export async function takeFromDb(db: Db, spec: DbBucketSpec, key: string): Promise<boolean> {
  const k = bucketKey(spec.name, key);
  const cap = spec.capacity;
  const rate = spec.refillPerSecond;
  const refilled = sql`least(${cap}::float8, b.tokens + greatest(0, extract(epoch from (statement_timestamp() - b.updated_at))) * ${rate}::float8)`;
  const newTokens = sql`(case when ${refilled} >= 1 then ${refilled} - 1 else ${refilled} end)`;
  const newUpdated = sql`greatest(b.updated_at, statement_timestamp())`;
  const res = await db.execute(sql`
    insert into rate_limit_buckets as b (key, tokens, last_allowed, updated_at, full_at)
    values (${k}, ${cap - 1}::float8, true, statement_timestamp(),
            statement_timestamp() + make_interval(secs => 1.0 / ${rate}::float8))
    on conflict (key) do update set
      tokens = ${newTokens},
      last_allowed = (${refilled} >= 1),
      updated_at = ${newUpdated},
      full_at = ${newUpdated} + make_interval(secs => (${cap}::float8 - ${newTokens}) / ${rate}::float8)
    returning last_allowed
  `);
  const rows = (Array.isArray(res) ? res : (res as { rows: unknown[] }).rows) as { last_allowed: boolean }[];
  const allowed = rows[0]?.last_allowed === true;

  if (++calls % PRUNE_EVERY === 0) {
    // Best effort; never fails the request.
    void db
      .execute(sql`delete from rate_limit_buckets where key in (select key from rate_limit_buckets where full_at < statement_timestamp() limit ${PRUNE_BATCH})`)
      .catch(() => undefined);
  }
  return allowed;
}

/** Test/ops helper: remove every bucket that is already full again. Returns nothing; bounded by `limit`. */
export async function pruneRateLimitBuckets(db: Db, limit = PRUNE_BATCH): Promise<void> {
  await db.execute(sql`delete from rate_limit_buckets where key in (select key from rate_limit_buckets where full_at < statement_timestamp() limit ${limit})`);
}
