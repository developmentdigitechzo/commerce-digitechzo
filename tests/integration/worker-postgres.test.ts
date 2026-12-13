/**
 * Opt-in: the worker tick under REAL concurrent connections (PGlite serialises queries, so only a real
 * server proves FOR UPDATE SKIP LOCKED + the atomic reconcile slot).
 *   TEST_DATABASE_URL=postgres://user@host:5432/emptydb npx vitest run tests/integration/worker-postgres.test.ts
 * Skipped when TEST_DATABASE_URL is not set. Use a throwaway database: it is migrated and written to.
 */
import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/factory";
import { connectCustomStore } from "@/server/modules/integrations";
import { ingestEvent } from "@/server/modules/events";
import { createAutomation, listRuns, setAutomationStatus } from "@/server/modules/automations";
import { recordConsent } from "@/server/modules/automation-consent";
import { createNativeStore } from "@/server/modules/stores";
import { FakeMessageSender, type MessageSender } from "@/server/modules/message-sender";
import { runWorkerTick } from "@/server/worker/tick";
import { makeTenant } from "../helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("worker tick on real Postgres", () => {
  it("parallel ticks process every run exactly once and reconcile once", async () => {
    const db = await createDb({ databaseUrl: url });
    const t = await makeTenant(db, "wpg");
    await createNativeStore(db, t, { name: "Native PG", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
    const { secret, store } = await connectCustomStore(db, t, { name: "PG Shop", websiteUrl: "https://wpg.example.com" });
    const a = await createAutomation(db, t, store.id, {
      name: "Recovery",
      definition: {
        version: 1,
        trigger: { events: ["add_to_cart"] },
        dedupeBy: ["cart_id"],
        steps: [{ type: "action", action: "send_message", channel: "email", contactPath: "data.email", template: "t" }],
      },
    });
    await setAutomationStatus(db, t, a.id, "active");
    await recordConsent(db, t, store.id, { contact: "a@x.test", channel: "email", status: "granted", source: "test" });
    const now = new Date();
    const N = 40;
    for (let i = 0; i < N; i++) {
      await ingestEvent(db, {
        authorization: `Bearer ${secret}`,
        now,
        rawBody: JSON.stringify({
          event_id: `wpg-${i}`, event_name: "add_to_cart", schema_version: 1, occurred_at: now.toISOString(),
          subject: { cart_id: `c${i}` }, data: { email: "a@x.test" },
        }),
      });
    }
    const inner = new FakeMessageSender();
    const calls = new Map<string, number>();
    const sender: MessageSender = {
      send: async (m) => {
        calls.set(m.idempotencyKey, (calls.get(m.idempotencyKey) ?? 0) + 1);
        await new Promise((r) => setTimeout(r, 10));
        return inner.send(m);
      },
    };
    const later = new Date(now.getTime() + 3_600_000);
    const ticks = await Promise.all(
      Array.from({ length: 6 }, (_, i) => runWorkerTick(db, { now: later, sender, workerId: `w${i}`, chunkSize: 4, perTenantTickLimit: 100, maxRuns: 40 })),
    );
    expect(ticks.reduce((n, r) => n + r.runs.claimed, 0)).toBe(N);
    expect(inner.sent).toHaveLength(N);
    expect([...calls.values()].every((n) => n === 1)).toBe(true);
    expect((await listRuns(db, t, store.id, { limit: 200 })).every((r) => r.status === "completed")).toBe(true);
    expect(ticks.filter((r) => r.reconciledStores !== null)).toHaveLength(1);
  });
});
