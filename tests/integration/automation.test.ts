import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, automationRuns, automationTasks, consentRecords, events, operations } from "@/server/db/schema";
import { connectCustomStore } from "@/server/modules/integrations";
import { ingestEvent } from "@/server/modules/events";
import {
  cancelAutomationRun,
  createAutomation,
  listRuns,
  setAutomationStatus,
  updateAutomation,
  listAutomations,
} from "@/server/modules/automations";
import { listConsentHistory, recordConsent } from "@/server/modules/automation-consent";
import { abandonedCartTemplate, type AutomationDefinitionInput } from "@/server/modules/automation-definition";
import { processDueRuns } from "@/server/modules/automation-engine";
import { FakeMessageSender, type MessageSender, type SendResult } from "@/server/modules/message-sender";
import type { TenantContext } from "@/server/tenancy/permissions";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
// A worker is global (it serves every tenant), so each test gets its own database to keep due-job sets isolated.
beforeEach(async () => {
  db = await freshDb();
});

const T0 = Date.now();
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms);
let seq = 0;

interface Shop {
  owner: TenantContext;
  storeId: string;
  secret: string;
}

async function makeShop(label: string): Promise<Shop> {
  const t = await makeTenant(db, label);
  const { secret, store } = await connectCustomStore(db, t, { name: `Shop ${label}`, websiteUrl: `https://${label}.example.com` });
  return { owner: t, storeId: store.id, secret };
}

async function emit(
  shop: Shop,
  name: string,
  p: { cart?: string; customer?: string; order?: string; email?: string; at?: number; occurredAt?: number; eventId?: string; data?: object } = {},
) {
  seq += 1;
  const nowMs = p.at ?? 0;
  const res = await ingestEvent(db, {
    authorization: `Bearer ${shop.secret}`,
    now: at(nowMs),
    rawBody: JSON.stringify({
      event_id: p.eventId ?? `e${seq}`,
      event_name: name,
      schema_version: 1,
      occurred_at: at(p.occurredAt ?? nowMs).toISOString(),
      subject: { ...(p.cart && { cart_id: p.cart }), ...(p.customer && { customer_id: p.customer }), ...(p.order && { order_id: p.order }) },
      data: { ...(p.email && { email: p.email }), ...p.data },
    }),
  });
  expect(res.ok).toBe(true);
  return res;
}

async function activate(shop: Shop, def: AutomationDefinitionInput = abandonedCartTemplate(), name = "Abandoned cart") {
  const a = await createAutomation(db, shop.owner, shop.storeId, { name, definition: def });
  expect(a.status).toBe("draft");
  return setAutomationStatus(db, shop.owner, a.id, "active");
}

const grant = (shop: Shop, contact: string, status: "granted" | "revoked" = "granted") =>
  recordConsent(db, shop.owner, shop.storeId, { contact, channel: "email", status, source: "checkout_form" });

const runs = (shop: Shop) => listRuns(db, shop.owner, shop.storeId);

describe("run creation and idempotency", () => {
  it("creates a run only for ACTIVE automations; draft/paused create none", async () => {
    const shop = await makeShop("draftno");
    const a = await createAutomation(db, shop.owner, shop.storeId, { name: "Draft one", definition: abandonedCartTemplate() });
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    expect(await runs(shop)).toHaveLength(0);
    await setAutomationStatus(db, shop.owner, a.id, "active");
    await setAutomationStatus(db, shop.owner, a.id, "paused");
    await emit(shop, "add_to_cart", { cart: "c2", email: "a@x.test" });
    expect(await runs(shop)).toHaveLength(0);
  });

  it("same event delivered twice -> one run; a second event for the same cart -> still one run", async () => {
    const shop = await makeShop("idem");
    await activate(shop);
    await emit(shop, "checkout_started", { cart: "c1", email: "a@x.test", eventId: "dup-1" });
    const dup = await emit(shop, "checkout_started", { cart: "c1", email: "a@x.test", eventId: "dup-1" });
    expect(dup).toMatchObject({ status: "duplicate" });
    expect(await runs(shop)).toHaveLength(1);
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" }); // same cart, new event
    expect(await runs(shop)).toHaveLength(1);
    await emit(shop, "add_to_cart", { cart: "c2", email: "a@x.test" });
    expect(await runs(shop)).toHaveLength(2);
    const jobs = await db.select().from(operations).where(eq(operations.tenantId, shop.owner.tenantId));
    expect(jobs.filter((j) => j.kind === "automation.run")).toHaveLength(2); // no orphan jobs
  });

  it("concurrent duplicate deliveries create exactly one run", async () => {
    const shop = await makeShop("idemrace");
    await activate(shop);
    await Promise.all(Array.from({ length: 5 }, () => emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test", eventId: "same" })));
    expect(await runs(shop)).toHaveLength(1);
  });

  it("conditions gate run creation; non-matching events and invalid stored definitions create nothing", async () => {
    const shop = await makeShop("cond");
    await activate(shop, {
      version: 1,
      trigger: { events: ["order_created"] },
      conditions: [{ path: "data.total", op: "gte", value: 100 }],
      steps: [{ type: "action", action: "record_task", title: "VIP order" }],
    });
    await emit(shop, "order_created", { order: "o1", data: { total: 50 } });
    await emit(shop, "product_viewed", { data: { total: 500 } });
    expect(await runs(shop)).toHaveLength(0);
    await emit(shop, "order_created", { order: "o2", data: { total: 150 } });
    expect(await runs(shop)).toHaveLength(1);
  });

  it("a broken automation never rejects or loses the event", async () => {
    const shop = await makeShop("broken");
    const a = await activate(shop);
    await db.execute(`update automations set definition = '{"garbage":true}'::jsonb where id = '${a.id}'`);
    const res = await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    expect(res).toMatchObject({ ok: true, status: "accepted" });
    expect(await runs(shop)).toHaveLength(0);
    expect(await db.select().from(events).where(eq(events.tenantId, shop.owner.tenantId))).toHaveLength(1);
  });
});

describe("abandoned-cart recovery with fake sender and fake clock", () => {
  it("waits out the delay, then sends once via the sender and only then reports completed", async () => {
    const shop = await makeShop("happy");
    await activate(shop);
    await grant(shop, "Buyer@X.test");
    const sender = new FakeMessageSender();
    await emit(shop, "add_to_cart", { cart: "c1", email: "buyer@x.test" });

    let [run] = await runs(shop);
    expect(run).toMatchObject({ status: "queued", stepIndex: 1, totalSteps: 2 });
    expect(run!.nextRunAt!.getTime()).toBe(at(60 * MIN).getTime());

    expect(await processDueRuns(db, { now: at(59 * MIN), sender })).toMatchObject({ claimed: 0 });
    expect(sender.sent).toHaveLength(0);
    expect((await runs(shop))[0]!.status).toBe("queued"); // never "completed" while only queued

    const s = await processDueRuns(db, { now: at(60 * MIN), sender, workerId: "w1" });
    expect(s).toMatchObject({ claimed: 1, completed: 1 });
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]).toMatchObject({ to: "buyer@x.test", channel: "email", tenantId: shop.owner.tenantId, storeId: shop.storeId });
    [run] = await runs(shop);
    expect(run).toMatchObject({ status: "completed", stopReason: null });
    expect(run!.finishedAt).not.toBeNull();
    expect(JSON.stringify(run!.stepLog)).toContain('"outcome":"sent"');
    // job row agrees
    const [op] = await db.select().from(operations).where(eq(operations.tenantId, shop.owner.tenantId));
    expect(op).toMatchObject({ status: "completed", lockedUntil: null });
    // nothing left to do
    expect(await processDueRuns(db, { now: at(120 * MIN), sender })).toMatchObject({ claimed: 0 });
    expect(sender.sent).toHaveLength(1);
  });

  it("order_created for the same cart cancels the pending run immediately", async () => {
    const shop = await makeShop("stop1");
    await activate(shop);
    await grant(shop, "a@x.test");
    const sender = new FakeMessageSender();
    await emit(shop, "checkout_started", { cart: "c1", email: "a@x.test" });
    await emit(shop, "checkout_started", { cart: "c2", email: "a@x.test" });
    await emit(shop, "order_created", { cart: "c1", order: "o1", at: 10 * MIN });
    const byCart = await runs(shop);
    expect(byCart.filter((r) => r.status === "cancelled")).toHaveLength(1);
    const cancelled = byCart.find((r) => r.status === "cancelled")!;
    expect(cancelled.stopReason).toBe("stopped:order_created");
    await processDueRuns(db, { now: at(61 * MIN), sender });
    expect(sender.sent).toHaveLength(1); // only c2's reminder
  });

  it("payment_completed for the same customer stops it too; an unrelated customer does not", async () => {
    const shop = await makeShop("stop2");
    await activate(shop);
    await grant(shop, "a@x.test");
    const sender = new FakeMessageSender();
    await emit(shop, "add_to_cart", { cart: "c1", customer: "u1", email: "a@x.test" });
    await emit(shop, "payment_completed", { customer: "someone-else", at: MIN });
    expect((await runs(shop))[0]!.status).toBe("queued");
    await emit(shop, "payment_completed", { customer: "u1", at: 2 * MIN });
    expect((await runs(shop))[0]).toMatchObject({ status: "cancelled", stopReason: "stopped:payment_completed" });
    await processDueRuns(db, { now: at(70 * MIN), sender });
    expect(sender.sent).toHaveLength(0);
  });

  it("a stop event that arrived BEFORE the run existed is still honoured at execution time", async () => {
    const shop = await makeShop("stoplate");
    await activate(shop);
    await grant(shop, "a@x.test");
    const sender = new FakeMessageSender();
    await emit(shop, "order_created", { cart: "c1", order: "o1", occurredAt: 2 * MIN });
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test", occurredAt: MIN, at: 3 * MIN }); // late delivery, earlier occurred_at
    expect((await runs(shop))[0]!.status).toBe("queued");
    const s = await processDueRuns(db, { now: at(64 * MIN), sender });
    expect(s).toMatchObject({ cancelled: 1 });
    expect(sender.sent).toHaveLength(0);
    expect((await runs(shop))[0]).toMatchObject({ status: "cancelled", stopReason: "stopped:order_created" });
  });

  it("a purchase that happened BEFORE the cart event does not stop it", async () => {
    const shop = await makeShop("stopold");
    await activate(shop);
    await grant(shop, "a@x.test");
    const sender = new FakeMessageSender();
    await emit(shop, "order_created", { customer: "u1", order: "o0", at: 0 });
    await emit(shop, "add_to_cart", { cart: "c9", customer: "u1", email: "a@x.test", at: 5 * MIN });
    await processDueRuns(db, { now: at(70 * MIN), sender });
    expect(sender.sent).toHaveLength(1);
  });
});

describe("consent gate", () => {
  it("no consent -> skipped_no_consent, nothing sent, not reported completed", async () => {
    const shop = await makeShop("c0");
    await activate(shop);
    const sender = new FakeMessageSender();
    await emit(shop, "add_to_cart", { cart: "c1", email: "nobody@x.test" });
    await processDueRuns(db, { now: at(61 * MIN), sender });
    expect(sender.sent).toHaveLength(0);
    expect(sender.attemptsByKey.size).toBe(0);
    const [r] = await runs(shop);
    expect(r).toMatchObject({ status: "cancelled", stopReason: "skipped_no_consent" });
    expect(JSON.stringify(r!.stepLog)).toContain("skipped_no_consent");
  });

  it("revoked consent (latest row wins) -> skipped; re-granted -> sent", async () => {
    const shop = await makeShop("c1");
    await activate(shop);
    const sender = new FakeMessageSender();
    await grant(shop, "a@x.test", "granted");
    await grant(shop, "A@X.test", "revoked");
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    await processDueRuns(db, { now: at(61 * MIN), sender });
    expect(sender.sent).toHaveLength(0);
    expect((await runs(shop))[0]).toMatchObject({ status: "cancelled", stopReason: "skipped_no_consent" });

    await grant(shop, "a@x.test", "granted");
    await emit(shop, "add_to_cart", { cart: "c2", email: "a@x.test", at: 100 * MIN });
    await processDueRuns(db, { now: at(161 * MIN), sender });
    expect(sender.sent).toHaveLength(1);
  });

  it("consent is per channel/contact/store; history is append-only and ordered", async () => {
    const shop = await makeShop("c2");
    const other = await makeShop("c2b");
    await grant(shop, "a@x.test", "granted");
    await grant(shop, "a@x.test", "revoked");
    await grant(shop, "a@x.test", "granted");
    const hist = await listConsentHistory(db, shop.owner, shop.storeId, { contact: "a@x.test", channel: "email" });
    expect(hist.map((h) => h.status)).toEqual(["granted", "revoked", "granted"]);
    expect(hist.every((h) => h.source === "checkout_form")).toBe(true);
    expect(await listConsentHistory(db, shop.owner, shop.storeId, { contact: "a@x.test", channel: "sms" })).toHaveLength(0);
    // other tenant's store with the same contact has no consent
    expect(await db.select().from(consentRecords).where(eq(consentRecords.tenantId, other.owner.tenantId))).toHaveLength(0);
    // audit never contains the raw contact
    const audits = await db.select().from(auditLogs).where(eq(auditLogs.tenantId, shop.owner.tenantId));
    expect(audits.filter((a) => a.action.startsWith("consent."))).toHaveLength(3);
    expect(JSON.stringify(audits)).not.toContain("a@x.test");
    await expect(recordConsent(db, shop.owner, shop.storeId, { contact: "nope", channel: "email", status: "granted", source: "x" })).rejects.toMatchObject({ code: "validation" });
  });

  it("an event with no usable contact is skipped, never guessed", async () => {
    const shop = await makeShop("c3");
    await activate(shop, {
      version: 1,
      trigger: { events: ["checkout_started"] },
      steps: [{ type: "action", action: "send_message", channel: "email", contactPath: "data.email", template: "t" }],
    });
    const sender = new FakeMessageSender();
    await emit(shop, "checkout_started", { cart: "c1" });
    await processDueRuns(db, { now: at(MIN), sender });
    expect(sender.sent).toHaveLength(0);
    expect((await runs(shop))[0]).toMatchObject({ status: "cancelled", stopReason: "skipped_no_contact" });
  });

  it("without a configured provider the run needs attention instead of faking success", async () => {
    const shop = await makeShop("c4");
    await activate(shop);
    await grant(shop, "a@x.test");
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    await processDueRuns(db, { now: at(61 * MIN) }); // default UnconfiguredMessageSender
    const [r] = await runs(shop);
    expect(r).toMatchObject({ status: "needs_attention" });
    expect(r!.lastError).toMatch(/provider/i);
  });
});

describe("retry, backoff and failure", () => {
  const retryable = (n: number): SendResult[] => Array.from({ length: n }, () => ({ ok: false, kind: "retryable", error: "provider timeout" }));

  async function setup(label: string) {
    const shop = await makeShop(label);
    await activate(shop);
    await grant(shop, "a@x.test");
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    return shop;
  }

  it("retries with exponential backoff, then sends exactly once", async () => {
    const shop = await setup("retry");
    const sender = new FakeMessageSender().script(...retryable(2));
    let now = 60 * MIN;
    let s = await processDueRuns(db, { now: at(now), sender, backoffBaseMs: 30_000 });
    expect(s).toMatchObject({ claimed: 1, retried: 1 });
    let [r] = await runs(shop);
    expect(r).toMatchObject({ status: "queued", lastError: "provider timeout" });
    expect(r!.nextRunAt!.getTime()).toBe(at(now + 30_000).getTime());

    expect(await processDueRuns(db, { now: at(now + 29_000), sender })).toMatchObject({ claimed: 0 }); // not yet
    now += 30_000;
    s = await processDueRuns(db, { now: at(now), sender, backoffBaseMs: 30_000 });
    expect(s.retried).toBe(1);
    [r] = await runs(shop);
    expect(r!.nextRunAt!.getTime()).toBe(at(now + 60_000).getTime()); // doubled

    now += 60_000;
    s = await processDueRuns(db, { now: at(now), sender });
    expect(s.completed).toBe(1);
    expect(sender.sent).toHaveLength(1);
    expect((await runs(shop))[0]).toMatchObject({ status: "completed", lastError: null });
  });

  it("ends failed (not completed) after max attempts", async () => {
    const shop = await setup("maxatt");
    const sender = new FakeMessageSender().script(...retryable(10));
    let now = 60 * MIN;
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) {
      await processDueRuns(db, { now: at(now), sender });
      seen.push((await runs(shop))[0]!.status);
      now += 2 * 60 * MIN;
    }
    expect(seen.slice(0, 4)).toEqual(["queued", "queued", "queued", "queued"]);
    expect(seen[4]).toBe("failed");
    expect(sender.attemptsByKey.size).toBe(1);
    expect([...sender.attemptsByKey.values()][0]).toBe(5);
    expect(sender.sent).toHaveLength(0);
    const [r] = await runs(shop);
    expect(r!.lastError).toMatch(/gave up after 5 attempts/);
    const [op] = await db.select().from(operations).where(eq(operations.tenantId, shop.owner.tenantId));
    expect(op).toMatchObject({ status: "failed", attempts: 5 });
    expect(op!.finishedAt).not.toBeNull();
  });

  it("a thrown sender error is retryable; a permanent error fails immediately", async () => {
    const shop = await setup("perm");
    const throwing: MessageSender = { send: async () => { throw new Error("socket hang up secret=abc"); } };
    await processDueRuns(db, { now: at(60 * MIN), sender: throwing });
    let [r] = await runs(shop);
    expect(r).toMatchObject({ status: "queued" });
    expect(r!.lastError).not.toContain("secret"); // internal error text never persisted
    const sender = new FakeMessageSender().script({ ok: false, kind: "permanent", error: "invalid recipient" });
    await processDueRuns(db, { now: at(70 * MIN), sender });
    [r] = await runs(shop);
    expect(r).toMatchObject({ status: "failed", lastError: "invalid recipient" });
  });

  it("multi-step runs resume from the checkpoint: completed actions are not repeated on retry", async () => {
    const shop = await makeShop("resume");
    await activate(shop, {
      version: 1,
      trigger: { events: ["checkout_started"] },
      steps: [
        { type: "action", action: "record_task", title: "first" },
        { type: "action", action: "send_message", channel: "email", contactPath: "data.email", template: "t" },
      ],
    });
    await grant(shop, "a@x.test");
    await emit(shop, "checkout_started", { cart: "c1", email: "a@x.test" });
    const sender = new FakeMessageSender().script(...retryable(1));
    await processDueRuns(db, { now: at(MIN), sender });
    const [mid] = await runs(shop);
    expect(mid).toMatchObject({ status: "queued", stepIndex: 1 });
    await processDueRuns(db, { now: at(10 * MIN), sender });
    expect((await runs(shop))[0]).toMatchObject({ status: "completed" });
    expect(await db.select().from(automationTasks).where(eq(automationTasks.tenantId, shop.owner.tenantId))).toHaveLength(1);
  });
});

describe("concurrency, leases and bounded batches", () => {
  async function manyRuns(label: string, n: number) {
    const shop = await makeShop(label);
    await activate(shop);
    await grant(shop, "a@x.test");
    for (let i = 0; i < n; i++) await emit(shop, "add_to_cart", { cart: `c${i}`, email: "a@x.test" });
    return shop;
  }

  it("concurrent workers never execute the same job twice", async () => {
    const shop = await manyRuns("conc", 9);
    const sender = new FakeMessageSender();
    const results = await Promise.all(
      ["w1", "w2", "w3", "w4"].map((w) => processDueRuns(db, { now: at(61 * MIN), sender, workerId: w, batchSize: 5, perTenantLimit: 9 })),
    );
    let claimed = results.reduce((n, r) => n + r.claimed, 0);
    // On a real server parallel workers can pick the same candidates; the losers skip them and the rest wait for
    // the next pass. What must hold: every job runs, and none runs twice.
    for (let i = 0; i < 3 && claimed < 9; i++) claimed += (await processDueRuns(db, { now: at(61 * MIN), sender, workerId: "w5", batchSize: 5, perTenantLimit: 9 })).claimed;
    expect(claimed).toBe(9);
    expect(sender.sent).toHaveLength(9);
    expect([...sender.attemptsByKey.values()].every((n) => n === 1)).toBe(true);
    expect((await runs(shop)).every((r) => r.status === "completed")).toBe(true);
  });

  it("bounded batches: one pass handles at most batchSize; the rest wait for the next pass", async () => {
    const shop = await manyRuns("batch", 7);
    const sender = new FakeMessageSender();
    expect(await processDueRuns(db, { now: at(61 * MIN), sender, batchSize: 3, perTenantLimit: 50 })).toMatchObject({ claimed: 3, completed: 3 });
    expect(sender.sent).toHaveLength(3);
    expect((await runs(shop)).filter((r) => r.status === "queued")).toHaveLength(4);
    expect(await processDueRuns(db, { now: at(61 * MIN), sender, batchSize: 0, perTenantLimit: 50 })).toMatchObject({ claimed: 1 }); // clamps to >= 1
    expect(await processDueRuns(db, { now: at(61 * MIN), sender, batchSize: 100000, perTenantLimit: 50 })).toMatchObject({ claimed: 3 });
  });

  it("per-tenant fairness: a busy tenant cannot starve a small one, and tenants are never mixed", async () => {
    const big = await manyRuns("fairbig", 8);
    const small = await manyRuns("fairsmall", 2);
    const sender = new FakeMessageSender();
    const s = await processDueRuns(db, { now: at(61 * MIN), sender, batchSize: 6, perTenantLimit: 3 });
    expect(s.claimed).toBe(5); // 3 from big + 2 from small, not 6 from big
    const byTenant = (id: string) => sender.sent.filter((m) => m.tenantId === id).length;
    expect(byTenant(big.owner.tenantId)).toBe(3);
    expect(byTenant(small.owner.tenantId)).toBe(2);
    for (const m of sender.sent) {
      const shop = m.tenantId === big.owner.tenantId ? big : small;
      expect(m.storeId).toBe(shop.storeId);
    }
  });

  it("lease expiry: a dead worker's job is recovered; a live lease is respected", async () => {
    const shop = await manyRuns("lease", 1);
    const sender = new FakeMessageSender();
    // Simulate a worker that claimed the job and died.
    await db
      .update(operations)
      .set({ status: "in_progress", attempts: 1, lockedUntil: at(70 * MIN), progress: { workerId: "dead", leaseToken: "old" } })
      .where(eq(operations.tenantId, shop.owner.tenantId));
    await db.update(automationRuns).set({ status: "in_progress" }).where(eq(automationRuns.tenantId, shop.owner.tenantId));
    expect(await processDueRuns(db, { now: at(65 * MIN), sender })).toMatchObject({ claimed: 0 }); // lease still held
    expect((await runs(shop))[0]!.status).toBe("in_progress");
    expect(await processDueRuns(db, { now: at(71 * MIN), sender })).toMatchObject({ claimed: 1, completed: 1 });
    expect(sender.sent).toHaveLength(1);
    const [op] = await db.select().from(operations).where(eq(operations.tenantId, shop.owner.tenantId));
    expect(op!.attempts).toBe(0);
  });

  it("a job whose lease keeps expiring is failed after max attempts, not retried forever", async () => {
    const shop = await manyRuns("poison", 1);
    await db
      .update(operations)
      .set({ status: "in_progress", attempts: 5, lockedUntil: at(62 * MIN), progress: { workerId: "dead", leaseToken: "old" } })
      .where(eq(operations.tenantId, shop.owner.tenantId));
    const sender = new FakeMessageSender();
    const s = await processDueRuns(db, { now: at(90 * MIN), sender });
    expect(s).toMatchObject({ claimed: 0, failed: 1 });
    expect(sender.sent).toHaveLength(0);
    expect((await runs(shop))[0]).toMatchObject({ status: "failed" });
  });

  it("a worker that lost its lease cannot mark the run completed", async () => {
    const shop = await manyRuns("stale", 1);
    // The "slow" sender: while it is sending, another worker takes over the job.
    const slow: MessageSender = {
      async send() {
        await db
          .update(operations)
          .set({ progress: { workerId: "other", leaseToken: "taken-over" } })
          .where(eq(operations.tenantId, shop.owner.tenantId));
        return { ok: true, providerMessageId: "m1" };
      },
    };
    const s = await processDueRuns(db, { now: at(61 * MIN), sender: slow });
    expect(s).toMatchObject({ claimed: 1, completed: 0, abandoned: 1 });
    expect((await runs(shop))[0]!.status).toBe("in_progress"); // the new lease holder decides the outcome
  });
});

describe("tenant isolation and permissions", () => {
  it("another tenant cannot read, manage or cancel runs, automations or consent; events never cross tenants", async () => {
    const a = await makeShop("isoa");
    const b = await makeShop("isob");
    const auto = await activate(a);
    await activate(b, abandonedCartTemplate(), "B own");
    await emit(a, "add_to_cart", { cart: "shared-cart", email: "a@x.test" });
    expect(await runs(b)).toHaveLength(0); // A's event did not trigger B's automation

    await expect(listRuns(db, b.owner, a.storeId)).rejects.toMatchObject({ code: "not_found" });
    await expect(listAutomations(db, b.owner, a.storeId)).rejects.toMatchObject({ code: "not_found" });
    await expect(createAutomation(db, b.owner, a.storeId, { name: "Evil", definition: abandonedCartTemplate() })).rejects.toMatchObject({ code: "not_found" });
    await expect(updateAutomation(db, b.owner, auto.id, { name: "Hijack" })).rejects.toMatchObject({ code: "not_found" });
    await expect(setAutomationStatus(db, b.owner, auto.id, "paused")).rejects.toMatchObject({ code: "not_found" });
    await expect(recordConsent(db, b.owner, a.storeId, { contact: "a@x.test", channel: "email", status: "granted", source: "x" })).rejects.toMatchObject({ code: "not_found" });
    await expect(listConsentHistory(db, b.owner, a.storeId, { contact: "a@x.test", channel: "email" })).rejects.toMatchObject({ code: "not_found" });
    const [runA] = await runs(a);
    await expect(cancelAutomationRun(db, b.owner, runA!.id)).rejects.toMatchObject({ code: "not_found" });
    expect((await runs(a))[0]!.status).toBe("queued");
    expect((await listAutomations(db, a.owner, a.storeId))[0]!.status).toBe("active");

    // B's purchase for the SAME cart id must not cancel A's run.
    await emit(b, "order_created", { cart: "shared-cart" });
    expect((await runs(a))[0]!.status).toBe("queued");
  });

  it("role matrix is enforced server-side", async () => {
    const shop = await makeShop("roles");
    const as = (role: TenantContext["role"]): TenantContext => ({ ...shop.owner, role });
    const def = abandonedCartTemplate();
    await expect(createAutomation(db, as("staff"), shop.storeId, { name: "Nope", definition: def })).rejects.toMatchObject({ code: "forbidden" });
    await expect(createAutomation(db, as("manager"), shop.storeId, { name: "Nope", definition: def })).rejects.toMatchObject({ code: "forbidden" });
    await expect(listRuns(db, as("staff"), shop.storeId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(listAutomations(db, as("manager"), shop.storeId)).resolves.toEqual([]);
    await expect(listRuns(db, as("analyst"), shop.storeId)).resolves.toEqual([]);
    await expect(recordConsent(db, as("manager"), shop.storeId, { contact: "a@x.test", channel: "email", status: "granted", source: "x" })).rejects.toMatchObject({ code: "forbidden" });
    const a = await createAutomation(db, as("admin"), shop.storeId, { name: "By admin", definition: def });
    await expect(setAutomationStatus(db, as("analyst"), a.id, "active")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("manage actions are audited; invalid definitions and illegal transitions are rejected", async () => {
    const shop = await makeShop("audit");
    await expect(createAutomation(db, shop.owner, shop.storeId, { name: "Bad", definition: { version: 1 } })).rejects.toMatchObject({ code: "validation" });
    await expect(createAutomation(db, shop.owner, shop.storeId, { name: "x", definition: abandonedCartTemplate() })).rejects.toMatchObject({ code: "validation" });
    const a = await createAutomation(db, shop.owner, shop.storeId, { name: "Audited", definition: abandonedCartTemplate() });
    await expect(setAutomationStatus(db, shop.owner, a.id, "paused")).rejects.toMatchObject({ code: "invalid_transition" });
    const upd = await updateAutomation(db, shop.owner, a.id, { definition: abandonedCartTemplate({ delayMinutes: 30 }) });
    expect(upd.definitionVersion).toBe(2);
    await setAutomationStatus(db, shop.owner, a.id, "active");
    await setAutomationStatus(db, shop.owner, a.id, "paused");
    await grant(shop, "a@x.test");
    const actions = (await db.select().from(auditLogs).where(eq(auditLogs.tenantId, shop.owner.tenantId))).map((l) => l.action);
    for (const want of ["automation.created", "automation.updated", "automation.activated", "automation.paused", "consent.granted"]) {
      expect(actions).toContain(want);
    }
  });

  it("runs snapshot the definition: editing an automation does not change in-flight runs", async () => {
    const shop = await makeShop("snap");
    const a = await activate(shop);
    await grant(shop, "a@x.test");
    const sender = new FakeMessageSender();
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    await updateAutomation(db, shop.owner, a.id, { definition: abandonedCartTemplate({ delayMinutes: 5 }) });
    const [r] = await db.select().from(automationRuns).where(eq(automationRuns.tenantId, shop.owner.tenantId));
    expect(r!.definitionVersion).toBe(1);
    await processDueRuns(db, { now: at(61 * MIN), sender });
    expect(sender.sent).toHaveLength(1);
  });

  it("pausing parks queued runs (nothing sends); resuming releases them; manual cancel works", async () => {
    const shop = await makeShop("pause");
    const a = await activate(shop);
    await grant(shop, "a@x.test");
    const sender = new FakeMessageSender();
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    await emit(shop, "add_to_cart", { cart: "c2", email: "a@x.test" });
    await setAutomationStatus(db, shop.owner, a.id, "paused");
    expect((await runs(shop)).map((r) => r.status)).toEqual(["paused", "paused"]);
    expect(await processDueRuns(db, { now: at(61 * MIN), sender })).toMatchObject({ claimed: 0 });
    expect(sender.sent).toHaveLength(0);
    await setAutomationStatus(db, shop.owner, a.id, "active");
    expect((await runs(shop)).map((r) => r.status)).toEqual(["queued", "queued"]);
    const [first] = await runs(shop);
    await cancelAutomationRun(db, shop.owner, first!.id);
    await expect(cancelAutomationRun(db, shop.owner, first!.id)).rejects.toMatchObject({ code: "invalid_transition" });
    await processDueRuns(db, { now: at(61 * MIN), sender });
    expect(sender.sent).toHaveLength(1);
    const all = await runs(shop);
    expect(all.filter((r) => r.status === "cancelled")).toHaveLength(1);
    expect(all.filter((r) => r.status === "completed")).toHaveLength(1);
  });

  it("record_task is idempotent per run/step and is tenant scoped", async () => {
    const shop = await makeShop("task");
    await activate(shop, { version: 1, trigger: { events: ["order_created"] }, steps: [{ type: "action", action: "record_task", title: "Follow up" }] }, "Task flow");
    await emit(shop, "order_created", { order: "o1" });
    await processDueRuns(db, { now: at(MIN) });
    const tasks = await db.select().from(automationTasks).where(and(eq(automationTasks.tenantId, shop.owner.tenantId)));
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ title: "Follow up", storeId: shop.storeId });
    expect((await runs(shop))[0]).toMatchObject({ status: "completed" });
  });
});
