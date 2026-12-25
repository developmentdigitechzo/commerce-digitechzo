import { randomUUID } from "node:crypto";
import { createDb, type Db } from "@/server/db/factory";
import { signUp } from "@/server/modules/accounts";
import { resolveSession } from "@/server/modules/accounts";
import type { TenantContext } from "@/server/tenancy/permissions";

/**
 * In-memory PGlite by default. Set TEST_PG_ADMIN_URL (a throwaway server, role allowed to CREATE DATABASE) to run
 * the whole suite on real Postgres: every call then gets its own new database.
 */
export async function freshDb(): Promise<Db> {
  const admin = process.env.TEST_PG_ADMIN_URL;
  if (admin) {
    const { default: postgres } = await import("postgres");
    const name = `t_${randomUUID().replaceAll("-", "")}`;
    const sql = postgres(admin, { max: 1 });
    await sql.unsafe(`create database ${name}`);
    await sql.end();
    const url = new URL(admin);
    url.pathname = `/${name}`;
    return createDb({ databaseUrl: url.toString() });
  }
  return createDb({ pgliteDir: "memory://" });
}

let counter = 0;

/** Creates a user + tenant and returns its owner context. */
export async function makeTenant(db: Db, label = "t"): Promise<TenantContext & { token: string; email: string }> {
  counter += 1;
  const email = `${label}${counter}-${Date.now()}@example.test`;
  const s = await signUp(db, {
    name: `User ${label}`,
    email,
    password: "correct-horse-battery",
    organizationName: `Org ${label}`,
  });
  const info = await resolveSession(db, s.token);
  if (!info?.context) throw new Error("no context");
  return { ...info.context, token: s.token, email };
}

export function eventBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    event_id: `evt_${Math.random().toString(36).slice(2)}`,
    event_name: "test_event",
    schema_version: 1,
    occurred_at: new Date().toISOString(),
    data: {},
    ...overrides,
  });
}
