import { createDb, type Db } from "@/server/db/factory";
import { signUp } from "@/server/modules/accounts";
import { resolveSession } from "@/server/modules/accounts";
import type { TenantContext } from "@/server/tenancy/permissions";

export async function freshDb(): Promise<Db> {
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
