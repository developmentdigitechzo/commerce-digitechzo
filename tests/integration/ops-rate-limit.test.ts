import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";

// getDb() is marked server-only; the marker throws outside the Next server bundle.
vi.mock("server-only", () => ({}));
import { sql } from "drizzle-orm";
import { freshDb } from "../helpers";
import { createDb } from "@/server/db/factory";
import { takeFromDb, pruneRateLimitBuckets } from "@/server/security/rate-limit-db";
import { RateLimiter } from "@/server/security/rate-limit";

const spec = (name: string, capacity = 5, refillPerSecond = 1) => ({ name, capacity, refillPerSecond });

describe("database-backed rate limiter", () => {
  it("allows the burst, then refuses, and keys are independent", async () => {
    const db = await freshDb();
    const s = spec("t1", 3, 0.001);
    const r = [];
    for (let i = 0; i < 5; i++) r.push(await takeFromDb(db, s, "a"));
    expect(r).toEqual([true, true, true, false, false]);
    expect(await takeFromDb(db, s, "b")).toBe(true);
    // same key under another limiter name is a different bucket
    expect(await takeFromDb(db, spec("t2", 3, 0.001), "a")).toBe(true);
  });

  it("refills with time", async () => {
    const db = await freshDb();
    const s = spec("refill", 2, 50); // 50 tokens/s
    expect(await takeFromDb(db, s, "k")).toBe(true);
    expect(await takeFromDb(db, s, "k")).toBe(true);
    expect(await takeFromDb(db, s, "k")).toBe(false);
    await new Promise((r) => setTimeout(r, 120));
    expect(await takeFromDb(db, s, "k")).toBe(true);
  });

  it("concurrent callers cannot overspend one bucket", async () => {
    const db = await freshDb();
    const s = spec("conc", 10, 0.0001);
    const results = await Promise.all(Array.from({ length: 60 }, () => takeFromDb(db, s, "same")));
    expect(results.filter(Boolean)).toHaveLength(10);
  });

  it("hashes over-long keys and stays bounded: prune removes buckets that are full again", async () => {
    const db = await freshDb();
    await takeFromDb(db, spec("long", 2, 1000), "x".repeat(500));
    const rows = await db.execute(sql`select key from rate_limit_buckets`);
    const list = (Array.isArray(rows) ? rows : (rows as { rows: { key: string }[] }).rows) as { key: string }[];
    expect(list[0]!.key.length).toBeLessThan(140);
    await new Promise((r) => setTimeout(r, 50)); // 1000/s refill: full again almost at once
    await pruneRateLimitBuckets(db);
    const after = await db.execute(sql`select count(*)::int as n from rate_limit_buckets`);
    const n = ((Array.isArray(after) ? after : (after as { rows: unknown[] }).rows) as { n: number }[])[0]!.n;
    expect(n).toBe(0);
  });
});

describe("RateLimiter.takeAsync backend selection", () => {
  const saved = process.env.RATE_LIMIT_STORE;
  beforeEach(() => {
    delete process.env.RATE_LIMIT_STORE;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.RATE_LIMIT_STORE;
    else process.env.RATE_LIMIT_STORE = saved;
  });

  it("uses the in-process bucket by default, identical to take()", async () => {
    const rl = new RateLimiter(2, 0.001, 100, "sel");
    expect(await rl.takeAsync("k")).toBe(true);
    expect(await rl.takeAsync("k")).toBe(true);
    expect(await rl.takeAsync("k")).toBe(false);
    expect(rl.take("k")).toBe(false); // shares the same in-process state
  });

  it("uses the shared Postgres bucket when RATE_LIMIT_STORE=database", async () => {
    process.env.RATE_LIMIT_STORE = "database";
    const g = globalThis as unknown as { __dtzDb?: Promise<unknown> };
    const prevDb = g.__dtzDb;
    const db = await freshDb();
    g.__dtzDb = Promise.resolve(db);
    try {
      const rl = new RateLimiter(2, 0.001, 100, "shared");
      expect(await rl.takeAsync("k")).toBe(true);
      expect(await rl.takeAsync("k")).toBe(true);
      expect(await rl.takeAsync("k")).toBe(false);
      // A second limiter object (a "second process") sees the same exhausted bucket.
      expect(await new RateLimiter(2, 0.001, 100, "shared").takeAsync("k")).toBe(false);
      const rows = await db.execute(sql`select count(*)::int as n from rate_limit_buckets where key = 'shared:k'`);
      expect(((Array.isArray(rows) ? rows : (rows as { rows: unknown[] }).rows) as { n: number }[])[0]!.n).toBe(1);
    } finally {
      g.__dtzDb = prevDb;
    }
  });

  it("falls back to the in-process bucket (not allow-all) when the shared store fails", async () => {
    process.env.RATE_LIMIT_STORE = "database";
    // No usable DATABASE_URL: point at a closed port so the shared path throws quickly.
    const prevUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgres://nobody:nopass@127.0.0.1:1/none";
    const g = globalThis as unknown as { __dtzDb?: unknown };
    const prevDb = g.__dtzDb;
    g.__dtzDb = Promise.reject(new Error("db down"));
    (g.__dtzDb as Promise<unknown>).catch(() => undefined);
    try {
      const rl = new RateLimiter(1, 0.001, 100, "fallback");
      expect(await rl.takeAsync("k")).toBe(true);
      expect(await rl.takeAsync("k")).toBe(false);
    } finally {
      g.__dtzDb = prevDb;
      if (prevUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevUrl;
    }
  });
});

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("database-backed rate limiter on real Postgres (opt-in, TEST_DATABASE_URL)", () => {
  it("two connection pools (two 'processes') share one bucket under real concurrency", async () => {
    const a = await createDb({ databaseUrl: url });
    const b = await createDb({ databaseUrl: url });
    const s = spec(`pg-${Date.now()}`, 10, 0.0001);
    const results = await Promise.all(Array.from({ length: 80 }, (_, i) => takeFromDb(i % 2 ? a : b, s, "shared")));
    expect(results.filter(Boolean)).toHaveLength(10);
  });
});
