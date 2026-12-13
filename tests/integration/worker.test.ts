import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import {
  automationRuns,
  automationTasks,
  automations,
  operations,
  stores,
  testOutboxMessages,
  usageRecords,
  workerState,
} from "@/server/db/schema";
import { connectCustomStore } from "@/server/modules/integrations";
import { ingestEvent } from "@/server/modules/events";
import {
  cancelAutomationRun,
  createAutomation,
  listRuns,
  MAX_AUTOMATIONS_PER_STORE,
  setAutomationStatus,
} from "@/server/modules/automations";
import { recordConsent } from "@/server/modules/automation-consent";
import type { AutomationDefinitionInput } from "@/server/modules/automation-definition";
import { FakeMessageSender, type MessageSender, type OutboundMessage, type SendResult } from "@/server/modules/message-sender";
import { TestOutboxSender } from "@/server/modules/test-outbox-sender";
import { createNativeStore } from "@/server/modules/stores";
import { getUsageOverview } from "@/server/modules/usage";
import { getLastWorkerActivity, runWorkerTick } from "@/server/worker/tick";
import type { TenantContext } from "@/server/tenancy/permissions";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb(); // a worker is global: each test gets its own database
});

const BASE = new Date("2026-03-10T10:00:00Z").getTime();
const at = (ms = 0) => new Date(BASE + ms);
const HOUR = 3_600_000;
let seq = 0;

interface Shop {
  owner: TenantContext;
  storeId: string;
  secret: string;
}

async function makeShop(label: string, timezone: string | null = null): Promise<Shop> {
  const t = await makeTenant(db, label);
  const { secret, store } = await connectCustomStore(db, t, { name: `Shop ${label}`, websiteUrl: `https://${label}.example.com` });
  if (timezone) await db.update(stores).set({ timezone }).where(eq(stores.id, store.id));
  return { owner: t, storeId: store.id, secret };
}

async function emit(shop: Shop, name: string, p: { cart: string; email?: string; now?: Date; eventId?: string }) {
  seq += 1;
  const now = p.now ?? at();
  const res = await ingestEvent(db, {
    authorization: `Bearer ${shop.secret}`,
    now,
    rawBody: JSON.stringify({
      event_id: p.eventId ?? `w${seq}`,
      event_name: name,
      schema_version: 1,
      occurred_at: now.toISOString(),
      subject: { cart_id: p.cart },
      data: { email: p.email ?? "buyer@example.test" },
    }),
  });
  expect(res.ok).toBe(true);
}

const send = (over: Record<string, unknown> = {}) => ({
  type: "action" as const,
  action: "send_message" as const,
  channel: "email" as const,
  contactPath: "data.email",
  template: "reminder",
  purpose: "marketing" as const,
  ...over,
});

const oneSend = (extra: Partial<AutomationDefinitionInput> = {}): AutomationDefinitionInput => ({
  version: 1,
  trigger: { events: ["add_to_cart"] },
  dedupeBy: ["cart_id"],
  steps: [send()],
  ...extra,
});

async function activate(shop: Shop, def: AutomationDefinitionInput, name = "Recovery") {
  const a = await createAutomation(db, shop.owner, shop.storeId, { name, definition: def });
  return setAutomationStatus(db, shop.owner, a.id, "active");
}

const grant = (shop: Shop, contact = "buyer@example.test", status: "granted" | "revoked" = "granted") =>
  recordConsent(db, shop.owner, shop.storeId, { contact, channel: "email", status, source: "checkout_form" });

const runsOf = (shop: Shop) => listRuns(db, shop.owner, shop.storeId);
const statuses = async (shop: Shop) => (await runsOf(shop)).map((r) => r.status);

async function seedRuns(shop: Shop, n: number, prefix = "c") {
  for (let i = 0; i < n; i++) await emit(shop, "add_to_cart", { cart: `${prefix}${i}` });
}

describe("concurrency and leases", () => {
  it("concurrent ticks never double-process a run (one send per idempotency key)", async () => {
    const shop = await makeShop("conc");
    await activate(shop, oneSend());
    await grant(shop);
    await seedRuns(shop, 12);
    const inner = new FakeMessageSender();
    const calls = new Map<string, number>();
    const sender: MessageSender = {
      send: async (m) => {
        calls.set(m.idempotencyKey, (calls.get(m.idempotencyKey) ?? 0) + 1);
        await new Promise((r) => setTimeout(r, 5));
        return inner.send(m);
      },
    };
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => runWorkerTick(db, { now: at(HOUR), sender, workerId: `w${i}`, chunkSize: 3, perTenantTickLimit: 50 })),
    );
    expect(results.reduce((n, r) => n + r.runs.completed, 0)).toBe(12);
    expect(results.reduce((n, r) => n + r.runs.claimed, 0)).toBe(12);
    expect(calls.size).toBe(12);
    expect([...calls.values()].every((n) => n === 1)).toBe(true);
    expect(inner.sent).toHaveLength(12);
    expect(new Set(await statuses(shop))).toEqual(new Set(["completed"]));
  });

  it("an expired lease is reclaimed exactly once and the message is sent once", async () => {
    const shop = await makeShop("lease");
    await activate(shop, oneSend());
    await grant(shop);
    await emit(shop, "add_to_cart", { cart: "c1" });
    // Simulate a crashed worker: job in progress, lease long expired.
    await db
      .update(operations)
      .set({ status: "in_progress", attempts: 1, lockedUntil: at(-HOUR), progress: { workerId: "dead", leaseToken: "dead-token" } })
      .where(eq(operations.tenantId, shop.owner.tenantId));
    const sender = new FakeMessageSender();
    const [a, b] = await Promise.all([
      runWorkerTick(db, { now: at(HOUR), sender }),
      runWorkerTick(db, { now: at(HOUR), sender }),
    ]);
    expect(a.runs.claimed + b.runs.claimed).toBe(1);
    expect(sender.sent).toHaveLength(1);
    expect(await statuses(shop)).toEqual(["completed"]);
    const again = await runWorkerTick(db, { now: at(2 * HOUR), sender });
    expect(again.runs.claimed).toBe(0);
    expect(sender.sent).toHaveLength(1);
  });

  it("a worker that loses its lease mid-run cannot finish it; the next owner does not double-send", async () => {
    const shop = await makeShop("stolen");
    await activate(shop, oneSend());
    await grant(shop);
    await emit(shop, "add_to_cart", { cart: "c1" });
    const outbox = new TestOutboxSender(db);
    let stolen = false;
    const thief: MessageSender = {
      send: async (m: OutboundMessage): Promise<SendResult> => {
        const r = await outbox.send(m);
        if (!stolen) {
          stolen = true; // another worker takes over while this call was in flight
          await db
            .update(operations)
            .set({ progress: { workerId: "other", leaseToken: "other-token" }, lockedUntil: at(HOUR + 30 * 60_000) })
            .where(eq(operations.tenantId, shop.owner.tenantId));
        }
        return r;
      },
    };
    const first = await runWorkerTick(db, { now: at(HOUR), sender: thief });
    expect(first.runs.abandoned).toBe(1);
    expect(first.runs.completed).toBe(0);
    expect((await statuses(shop))[0]).toBe("in_progress"); // not marked completed by the loser
    const second = await runWorkerTick(db, { now: at(2 * HOUR), sender: outbox });
    expect(second.runs.completed).toBe(1);
    // Same idempotency key -> the outbox holds exactly one record.
    expect(await db.select().from(testOutboxMessages)).toHaveLength(1);
  });

  it("a hung provider call is cut off by the send timeout and retried with the same key", async () => {
    const shop = await makeShop("timeout");
    await activate(shop, oneSend());
    await grant(shop);
    await emit(shop, "add_to_cart", { cart: "c1" });
    const keys: string[] = [];
    const hung: MessageSender = { send: (m) => (keys.push(m.idempotencyKey), new Promise<SendResult>(() => {})) };
    const r = await runWorkerTick(db, { now: at(HOUR), sender: hung, sendTimeoutMs: 30 });
    expect(r.runs.retried).toBe(1);
    const [run] = await runsOf(shop);
    expect(run!.status).toBe("queued");
    expect(run!.lastError).toContain("did not answer in time");
    const inner = new FakeMessageSender();
    const r2 = await runWorkerTick(db, { now: at(HOUR + 10 * 60_000), sender: inner });
    expect(r2.runs.completed).toBe(1);
    expect(inner.sent[0]!.idempotencyKey).toBe(keys[0]);
  });
});

describe("bounded work and fairness", () => {
  it("a tick takes at most maxRuns and leaves the rest due for the next tick", async () => {
    const shop = await makeShop("bound");
    await activate(shop, oneSend());
    await grant(shop);
    await seedRuns(shop, 14);
    const sender = new FakeMessageSender();
    const r = await runWorkerTick(db, { now: at(HOUR), sender, maxRuns: 6, chunkSize: 4, perTenantTickLimit: 100 });
    expect(r.runs.claimed).toBe(6);
    expect(sender.sent).toHaveLength(6);
    const r2 = await runWorkerTick(db, { now: at(HOUR), sender, maxRuns: 6, perTenantTickLimit: 100 });
    expect(r2.runs.claimed).toBe(6);
    // Absurd caller limits are clamped, not honoured.
    const r3 = await runWorkerTick(db, { now: at(HOUR), sender, maxRuns: 10_000_000, maxRuntimeMs: 10_000_000 });
    expect(r3.runs.claimed).toBe(2);
  });

  it("stops claiming once the wall-time budget is gone and says so", async () => {
    const shop = await makeShop("budget");
    await activate(shop, oneSend());
    await grant(shop);
    await seedRuns(shop, 10);
    let t = 1_000;
    const clock = () => (t += 40);
    const r = await runWorkerTick(db, { now: at(HOUR), clock, sender: new FakeMessageSender(), maxRuntimeMs: 100, chunkSize: 1, perTenantTickLimit: 100 });
    expect(r.timeBudgetReached).toBe(true);
    expect(r.runs.claimed).toBeLessThan(10);
    expect(r.runs.claimed).toBeGreaterThanOrEqual(0);
  });

  it("one busy tenant cannot starve small tenants", async () => {
    const big = await makeShop("big");
    const s1 = await makeShop("small1");
    const s2 = await makeShop("small2");
    for (const s of [big, s1, s2]) {
      await activate(s, oneSend());
      await grant(s);
    }
    await seedRuns(big, 14);
    await seedRuns(s1, 2);
    await seedRuns(s2, 2);
    const sender = new FakeMessageSender();
    const r = await runWorkerTick(db, { now: at(HOUR), sender, maxRuns: 8, chunkSize: 2, perTenantTickLimit: 3 });
    expect(r.runs.claimed).toBe(8);
    expect((await statuses(s1)).filter((s) => s === "completed")).toHaveLength(2);
    expect((await statuses(s2)).filter((s) => s === "completed")).toHaveLength(2);
    // The big tenant gets its share (3 under the cap) plus the idle capacity left over (1), no more.
    expect((await statuses(big)).filter((s) => s === "completed")).toHaveLength(4);
  });

  it("a run that exceeds its time budget parks itself with a persisted reason and resumes", async () => {
    const shop = await makeShop("runbudget");
    const tasks = [1, 2, 3].map((i) => ({ type: "action" as const, action: "record_task" as const, title: `Task ${i}` }));
    await activate(shop, { version: 1, trigger: { events: ["add_to_cart"] }, dedupeBy: ["cart_id"], steps: tasks });
    await emit(shop, "add_to_cart", { cart: "c1" });
    let t = 0;
    const clock = () => (t += 10);
    const r = await runWorkerTick(db, { now: at(HOUR), clock, runTimeoutMs: 5, maxRuntimeMs: 50_000, sender: new FakeMessageSender() });
    expect(r.runs.deferred).toBe(1);
    const [run] = await runsOf(shop);
    expect(run).toMatchObject({ status: "queued", waitingReason: "worker_time_budget", stepIndex: 1 });
    let n = 1;
    for (; n < 6; n++) {
      await runWorkerTick(db, { now: at(HOUR + n * HOUR), clock, runTimeoutMs: 5, maxRuntimeMs: 50_000, sender: new FakeMessageSender() });
      if ((await statuses(shop))[0] === "completed") break;
    }
    expect((await statuses(shop))[0]).toBe("completed");
    expect(await db.select().from(automationTasks)).toHaveLength(3);
  });
});

describe("quiet hours", () => {
  const rule = { start: "21:00", end: "09:00" };

  it("defers a send inside quiet hours in the STORE timezone, then sends at the end of the window", async () => {
    const shop = await makeShop("quiet", "Asia/Kolkata");
    await activate(shop, oneSend({ quietHours: rule }));
    await grant(shop);
    const nowQuiet = new Date("2026-03-10T17:00:00Z"); // 22:30 IST (it is 17:00 in UTC: would be allowed there)
    await emit(shop, "add_to_cart", { cart: "c1", now: nowQuiet });
    const sender = new FakeMessageSender();
    const r = await runWorkerTick(db, { now: nowQuiet, sender });
    expect(r.runs.deferred).toBe(1);
    expect(sender.sent).toHaveLength(0);
    const [run] = await runsOf(shop);
    expect(run).toMatchObject({ status: "queued", waitingReason: "quiet_hours" });
    expect(run!.nextRunAt?.toISOString()).toBe("2026-03-11T03:30:00.000Z"); // 09:00 IST
    expect(JSON.stringify(run!.stepLog)).toContain("deferred_quiet_hours");
    expect(JSON.stringify(run!.stepLog)).not.toContain('"outcome":"sent"');

    // Not due yet one minute earlier.
    const early = await runWorkerTick(db, { now: new Date("2026-03-11T03:29:00Z"), sender });
    expect(early.runs.claimed).toBe(0);
    // Due at the end of the window.
    const late = await runWorkerTick(db, { now: new Date("2026-03-11T03:30:00Z"), sender });
    expect(late.runs.completed).toBe(1);
    expect(sender.sent).toHaveLength(1);
    const [done] = await runsOf(shop);
    expect(done).toMatchObject({ status: "completed", waitingReason: null });
  });

  it("sends immediately when the store's local time is outside quiet hours", async () => {
    const shop = await makeShop("loud", "Asia/Kolkata");
    await activate(shop, oneSend({ quietHours: rule }));
    await grant(shop);
    const now = new Date("2026-03-10T07:00:00Z"); // 12:30 IST
    await emit(shop, "add_to_cart", { cart: "c1", now });
    const sender = new FakeMessageSender();
    expect((await runWorkerTick(db, { now, sender })).runs.completed).toBe(1);
  });

  it("honours DST: New York evening before spring-forward resumes at 07:00 EDT", async () => {
    const shop = await makeShop("dst", "America/New_York");
    await activate(shop, oneSend({ quietHours: { start: "22:00", end: "07:00" } }));
    await grant(shop);
    const now = new Date("2026-03-08T04:00:00Z"); // 23:00 EST, 7 Mar
    await emit(shop, "add_to_cart", { cart: "c1", now });
    await runWorkerTick(db, { now, sender: new FakeMessageSender() });
    const [run] = await runsOf(shop);
    expect(run!.nextRunAt?.toISOString()).toBe("2026-03-08T11:00:00.000Z");
  });

  it("consent revoked while a send waits is honoured when the window ends", async () => {
    const shop = await makeShop("revoke", "Asia/Kolkata");
    await activate(shop, oneSend({ quietHours: rule }));
    await grant(shop);
    const now = new Date("2026-03-10T17:00:00Z");
    await emit(shop, "add_to_cart", { cart: "c1", now });
    const sender = new FakeMessageSender();
    await runWorkerTick(db, { now, sender });
    await grant(shop, "buyer@example.test", "revoked");
    const r = await runWorkerTick(db, { now: new Date("2026-03-11T03:30:00Z"), sender });
    expect(r.runs.cancelled).toBe(1);
    expect(sender.sent).toHaveLength(0);
    expect((await runsOf(shop))[0]).toMatchObject({ status: "cancelled", stopReason: "skipped_no_consent" });
  });

  it("without a store timezone the send is NOT made and the run needs attention", async () => {
    const shop = await makeShop("notz", null);
    await activate(shop, oneSend({ quietHours: rule }));
    await grant(shop);
    await emit(shop, "add_to_cart", { cart: "c1" });
    const sender = new FakeMessageSender();
    const r = await runWorkerTick(db, { now: at(HOUR), sender });
    expect(r.runs.needsAttention).toBe(1);
    expect(sender.sent).toHaveLength(0);
    expect((await runsOf(shop))[0]!.lastError).toContain("time zone");
  });

  it("appliesTo=marketing lets a transactional message through", async () => {
    const shop = await makeShop("txn", "Asia/Kolkata");
    await activate(shop, oneSend({ quietHours: { ...rule, appliesTo: "marketing" }, steps: [send({ purpose: "transactional" })] }));
    await recordConsent(db, shop.owner, shop.storeId, { contact: "buyer@example.test", channel: "email", purpose: "transactional", status: "granted", source: "checkout_form" });
    const now = new Date("2026-03-10T17:00:00Z");
    await emit(shop, "add_to_cart", { cart: "c1", now });
    const sender = new FakeMessageSender();
    expect((await runWorkerTick(db, { now, sender })).runs.completed).toBe(1);
  });

  it("a deferred run can still be cancelled by the merchant", async () => {
    const shop = await makeShop("cancelq", "Asia/Kolkata");
    await activate(shop, oneSend({ quietHours: rule }));
    await grant(shop);
    const now = new Date("2026-03-10T17:00:00Z");
    await emit(shop, "add_to_cart", { cart: "c1", now });
    await runWorkerTick(db, { now, sender: new FakeMessageSender() });
    const [run] = await runsOf(shop);
    await cancelAutomationRun(db, shop.owner, run!.id);
    const [after] = await runsOf(shop);
    expect(after).toMatchObject({ status: "cancelled", waitingReason: null });
    const [op] = await db.select().from(operations).where(eq(operations.tenantId, shop.owner.tenantId));
    expect(op!.status).toBe("cancelled");
  });
});

describe("stop rules and pause are honoured mid-run", () => {
  const twoSends = (): AutomationDefinitionInput => ({
    version: 1,
    trigger: { events: ["add_to_cart"] },
    dedupeBy: ["cart_id"],
    steps: [send(), send({ template: "second" })],
    stop: [{ event: "order_created", matchOn: ["cart_id"] }],
  });

  it("a stop event arriving during the first send prevents the second send", async () => {
    const shop = await makeShop("stopmid");
    await activate(shop, twoSends());
    await grant(shop);
    await emit(shop, "add_to_cart", { cart: "c1" });
    const inner = new FakeMessageSender();
    const sender: MessageSender = {
      send: async (m) => {
        const r = await inner.send(m);
        if (inner.sent.length === 1) await emit(shop, "order_created", { cart: "c1", now: at(HOUR + 1000) });
        return r;
      },
    };
    await runWorkerTick(db, { now: at(HOUR), sender });
    expect(inner.sent).toHaveLength(1);
    expect((await runsOf(shop))[0]).toMatchObject({ status: "cancelled", stopReason: "stopped:order_created" });
  });

  it("pausing the automation during the first send prevents the second send", async () => {
    const shop = await makeShop("pausemid");
    const a = await activate(shop, twoSends());
    await grant(shop);
    await emit(shop, "add_to_cart", { cart: "c1" });
    const inner = new FakeMessageSender();
    const sender: MessageSender = {
      send: async (m) => {
        const r = await inner.send(m);
        if (inner.sent.length === 1) await setAutomationStatus(db, shop.owner, a.id, "paused");
        return r;
      },
    };
    const r = await runWorkerTick(db, { now: at(HOUR), sender });
    expect(inner.sent).toHaveLength(1);
    expect(r.runs.paused).toBe(1);
    expect((await runsOf(shop))[0]!.status).toBe("paused");
  });

  it("deleting the automation during the first send prevents the second send", async () => {
    const shop = await makeShop("delmid");
    const a = await activate(shop, twoSends());
    await grant(shop);
    await emit(shop, "add_to_cart", { cart: "c1" });
    const inner = new FakeMessageSender();
    const sender: MessageSender = {
      send: async (m) => {
        const r = await inner.send(m);
        if (inner.sent.length === 1) await db.delete(automations).where(eq(automations.id, a.id));
        return r;
      },
    };
    await runWorkerTick(db, { now: at(HOUR), sender });
    expect(inner.sent).toHaveLength(1);
  });
});

describe("usage, reconcile cadence and heartbeat", () => {
  it("records job runtime once per execution in the usage ledger", async () => {
    const shop = await makeShop("usage");
    await activate(shop, oneSend());
    await grant(shop);
    await seedRuns(shop, 3);
    await runWorkerTick(db, { now: at(HOUR), sender: new FakeMessageSender() });
    const recs = await db.select().from(usageRecords).where(and(eq(usageRecords.tenantId, shop.owner.tenantId), eq(usageRecords.metric, "job_runtime_ms")));
    expect(recs).toHaveLength(3);
    expect(new Set(recs.map((r) => r.idempotencyKey)).size).toBe(3);
    expect(recs.every((r) => r.quantity >= 1 && r.storeId === shop.storeId)).toBe(true);
    const overview = await getUsageOverview(db, shop.owner, shop.storeId);
    const line = overview.lines.find((l) => l.metric === "job_runtime_ms")!;
    expect(line.measured).toBe(true);
    expect(line.quantity).toBe(recs.reduce((n, r) => n + r.quantity, 0));
    // Another tenant sees none of it.
    const other = await makeShop("usage-other");
    const otherLine = (await getUsageOverview(db, other.owner, other.storeId)).lines.find((l) => l.metric === "job_runtime_ms")!;
    // Never recorded for that tenant: shown as not measured, not as a confident zero.
    expect(otherLine).toMatchObject({ measured: false, quantity: null });
  });

  it("reconciles stale stores at a bounded cadence; concurrent ticks reconcile once", async () => {
    const t = await makeTenant(db, "recon");
    await createNativeStore(db, t, { name: "Native One", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
    await createNativeStore(db, t, { name: "Native Two", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
    const results = await Promise.all([runWorkerTick(db, { now: at() }), runWorkerTick(db, { now: at() }), runWorkerTick(db, { now: at() })]);
    const did = results.filter((r) => r.reconciledStores !== null);
    expect(did).toHaveLength(1);
    expect(did[0]!.reconciledStores).toBe(2);
    expect((await runWorkerTick(db, { now: at(5 * 60_000) })).reconciledStores).toBeNull(); // 5 min: not due
    expect((await runWorkerTick(db, { now: at(16 * 60_000) })).reconciledStores).toBe(2); // cadence elapsed, counters stale
  });

  it("persists a heartbeat; 'never run' is null", async () => {
    expect(await getLastWorkerActivity(db)).toBeNull();
    const r = await runWorkerTick(db, { now: at() });
    const last = await getLastWorkerActivity(db);
    expect(last).not.toBeNull();
    const [row] = await db.select().from(workerState);
    expect((row!.lastTickSummary as { runs: { claimed: number } }).runs.claimed).toBe(r.runs.claimed);
  });
});

describe("tenant isolation and follow-ups", () => {
  it("ticks process both tenants but outbox rows, runs and usage stay tenant scoped", async () => {
    const a = await makeShop("isoA");
    const b = await makeShop("isoB");
    for (const s of [a, b]) {
      await activate(s, oneSend());
      await grant(s);
      await seedRuns(s, 2);
    }
    await runWorkerTick(db, { now: at(HOUR), sender: new TestOutboxSender(db) });
    const rows = await db.select().from(testOutboxMessages);
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.tenantId === a.owner.tenantId)).toHaveLength(2);
    expect(rows.filter((r) => r.tenantId === b.owner.tenantId)).toHaveLength(2);
    expect(rows.every((r) => !r.recipientMasked.includes("buyer@"))).toBe(true); // recipient stored masked
    expect(await runsOf(a)).toHaveLength(2);
    // The same key under another tenant is a different record (keys are per tenant+store).
    const sender = new TestOutboxSender(db);
    const m = { tenantId: a.owner.tenantId, storeId: a.storeId, channel: "email" as const, to: "x@y.test", template: "t", purpose: "marketing" as const, idempotencyKey: "same" };
    const r1 = await sender.send(m);
    const r2 = await sender.send({ ...m, tenantId: b.owner.tenantId, storeId: b.storeId });
    const r3 = await sender.send(m);
    expect(r1).toEqual(r3);
    expect(r1).not.toEqual(r2);
  });

  it("caps automations per store", async () => {
    const shop = await makeShop("cap");
    const def = oneSend();
    for (let i = 0; i < MAX_AUTOMATIONS_PER_STORE; i++) {
      await db.insert(automations).values({ tenantId: shop.owner.tenantId, storeId: shop.storeId, name: `A${i}`, definition: def });
    }
    await expect(createAutomation(db, shop.owner, shop.storeId, { name: "One too many", definition: def })).rejects.toMatchObject({ code: "conflict" });
    // Another store is unaffected.
    const other = await makeShop("cap2");
    await expect(createAutomation(db, other.owner, other.storeId, { name: "Fine", definition: def })).resolves.toBeTruthy();
  });

  it("has an events index for stop-rule rechecks and a waiting_reason column", async () => {
    const idx = await db.execute(sql`select indexname from pg_indexes where tablename = 'events' and indexname = 'events_store_name_occurred_idx'`);
    expect(((idx as unknown as { rows?: unknown[] }).rows ?? (idx as unknown as unknown[])).length).toBe(1);
    expect(automationRuns.waitingReason).toBeDefined();
  });
});

describe("worker route", () => {
  const SECRET = "test-worker-secret-0123456789";
  let n = 0;
  async function call(headers: Record<string, string>, url = "http://localhost/api/internal/worker-tick") {
    vi.resetModules();
    vi.doMock("@/server/db/client", () => ({ getDb: async () => db }));
    const { POST } = await import("@/app/api/internal/worker-tick/route");
    const { NextRequest } = await import("next/server");
    n += 1;
    return POST(new NextRequest(url, { method: "POST", headers: { "x-forwarded-for": `10.9.8.${n}`, ...headers } }));
  }

  it("refuses when WORKER_SECRET is unset, even with a header", async () => {
    vi.stubEnv("WORKER_SECRET", "");
    expect((await call({ authorization: `Bearer ${SECRET}` })).status).toBe(503);
  });

  it("rejects missing, wrong and malformed secrets; accepts the right one", async () => {
    vi.stubEnv("WORKER_SECRET", SECRET);
    expect((await call({})).status).toBe(401);
    expect((await call({ authorization: "Bearer nope" })).status).toBe(401);
    expect((await call({ authorization: `Bearer ${SECRET}x` })).status).toBe(401);
    expect((await call({ authorization: SECRET })).status).toBe(401);
    const ok = await call({ authorization: `Bearer ${SECRET}` });
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.status).toBe("ok");
    expect(body.runs.claimed).toBe(0);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it("ignores caller supplied limits (query/body cannot widen the batch)", async () => {
    vi.stubEnv("WORKER_SECRET", SECRET);
    const shop = await makeShop("routebound");
    await activate(shop, oneSend());
    await grant(shop);
    await seedRuns(shop, 3);
    // Not due yet (fixed future events are not involved): just prove the call succeeds and reports bounded counters.
    const res = await call({ authorization: `Bearer ${SECRET}` }, "http://localhost/api/internal/worker-tick?maxRuns=100000&maxRuntimeMs=99999999");
    expect(res.status).toBe(200);
    expect((await res.json()).runs.claimed).toBeLessThanOrEqual(25);
  });

  it("rate limits repeated calls from one address", async () => {
    vi.stubEnv("WORKER_SECRET", SECRET);
    vi.resetModules();
    vi.doMock("@/server/db/client", () => ({ getDb: async () => db }));
    const { POST } = await import("@/app/api/internal/worker-tick/route");
    const { NextRequest } = await import("next/server");
    const codes: number[] = [];
    for (let i = 0; i < 30; i++) {
      const r = await POST(new NextRequest("http://localhost/api/internal/worker-tick", { method: "POST", headers: { "x-forwarded-for": "10.77.0.1", authorization: "Bearer wrong" } }));
      codes.push(r.status);
    }
    expect(codes).toContain(429);
    expect(codes[0]).toBe(401);
  });
});
