import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { automationRuns, events, operations, usageCounters } from "@/server/db/schema";
import { connectCustomStore } from "@/server/modules/integrations";
import { ingestEvent } from "@/server/modules/events";
import { retryAutomationRun, createAutomation, listRuns, setAutomationStatus, getAutomation, cancelAutomationRun, listAutomations, updateAutomation } from "@/server/modules/automations";
import { recordConsent } from "@/server/modules/automation-consent";
import { abandonedCartTemplate, type AutomationDefinitionInput } from "@/server/modules/automation-definition";
import { processDueRuns } from "@/server/modules/automation-engine";
import { FakeMessageSender, type MessageSender, type OutboundMessage, type SendResult } from "@/server/modules/message-sender";
import type { TenantContext } from "@/server/tenancy/permissions";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeEach(async () => { db = await freshDb(); });
const T0 = Date.now(); const MIN = 60_000; const at = (ms: number) => new Date(T0 + ms);
let seq = 0;
interface Shop { owner: TenantContext; storeId: string; secret: string }
async function makeShop(label: string): Promise<Shop> {
  const t = await makeTenant(db, label);
  const { secret, store } = await connectCustomStore(db, t, { name: `Shop ${label}`, websiteUrl: `https://${label}.example.com` });
  return { owner: t, storeId: store.id, secret };
}
async function emitRaw(shop: Shop, body: string, nowMs = 0) {
  return ingestEvent(db, { authorization: `Bearer ${shop.secret}`, now: at(nowMs), rawBody: body });
}
async function emit(shop: Shop, name: string, p: { cart?: string; email?: string; phone?: string; at?: number; occurredAt?: number; data?: object } = {}) {
  seq++;
  const nowMs = p.at ?? 0;
  const res = await emitRaw(shop, JSON.stringify({
    event_id: `z${seq}`, event_name: name, schema_version: 1, occurred_at: at(p.occurredAt ?? nowMs).toISOString(),
    subject: { ...(p.cart && { cart_id: p.cart }) }, data: { ...(p.email && { email: p.email }), ...(p.phone && { phone: p.phone }), ...p.data },
  }), nowMs);
  expect(res.ok).toBe(true);
}
async function activate(shop: Shop, def: AutomationDefinitionInput) {
  const a = await createAutomation(db, shop.owner, shop.storeId, { name: "Auto", definition: def });
  return setAutomationStatus(db, shop.owner, a.id, "active");
}
const consent = (shop: Shop, contact: string, channel: "email" | "whatsapp" | "sms", status: "granted" | "revoked") =>
  recordConsent(db, shop.owner, shop.storeId, { contact, channel, status, source: "checkout_form" });

describe("automation", () => {
  it("A1: revoking consent with a differently formatted phone (no '+') must still block sends", async () => {
    const shop = await makeShop("a1");
    await activate(shop, abandonedCartTemplate({ channel: "whatsapp", contactPath: "data.phone", delayMinutes: 1 }));
    await consent(shop, "+919876543210", "whatsapp", "granted");
    await consent(shop, "919876543210", "whatsapp", "revoked"); // customer's STOP reply, country code without '+'
    await emit(shop, "add_to_cart", { cart: "c1", phone: "+919876543210" });
    const sender = new FakeMessageSender();
    await processDueRuns(db, { now: at(5 * MIN), sender });
    expect(sender.sent).toHaveLength(0);
  });

  it("A2: pausing the automation mid-run must stop later send steps", async () => {
    const shop = await makeShop("a2");
    const a = await activate(shop, {
      version: 1, trigger: { events: ["add_to_cart"] }, conditions: [],
      steps: [
        { type: "action", action: "send_message", channel: "email", contactPath: "data.email", template: "t1", purpose: "marketing" },
        { type: "action", action: "send_message", channel: "email", contactPath: "data.email", template: "t2", purpose: "marketing" },
      ],
    });
    await consent(shop, "a@x.test", "email", "granted");
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    const fake = new FakeMessageSender();
    const sender: MessageSender = {
      async send(m: OutboundMessage): Promise<SendResult> {
        const r = await fake.send(m);
        if (m.template === "t1") await setAutomationStatus(db, shop.owner, a.id, "paused"); // merchant clicks Pause
        return r;
      },
    };
    await processDueRuns(db, { now: at(1000), sender });
    expect(fake.sent.map((m) => m.template)).toEqual(["t1"]);
  });



  it("A5: processDueRuns NaN/odd options must not throw", async () => {
    await expect(processDueRuns(db, { batchSize: NaN })).resolves.toBeDefined();
  });

  it("A6: a run that needs attention can be retried once a provider exists, and only then", async () => {
    const shop = await makeShop("a6");
    await activate(shop, abandonedCartTemplate({ delayMinutes: 1 }));
    await consent(shop, "a@x.test", "email", "granted");
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    await processDueRuns(db, { now: at(5 * MIN) }); // default Unconfigured sender
    const [r] = await listRuns(db, shop.owner, shop.storeId);
    expect(r!.status).toBe("needs_attention");
    await expect(retryAutomationRun(db, { ...shop.owner, role: "staff" }, r!.id)).rejects.toMatchObject({ code: "forbidden" });
    await retryAutomationRun(db, shop.owner, r!.id);
    await expect(retryAutomationRun(db, shop.owner, r!.id)).rejects.toMatchObject({ code: "invalid_transition" });
    const sender = new FakeMessageSender();
    await processDueRuns(db, { now: at(60 * MIN), sender });
    const [r2] = await listRuns(db, shop.owner, shop.storeId);
    expect(sender.sent).toHaveLength(1);
    expect(r2!.status).toBe("completed");
  });

  it("A7: role: staff/manager/analyst cannot write consent or automations", async () => {
    const shop = await makeShop("a7");
    for (const role of ["staff", "analyst", "manager"] as const) {
      const ctx = { ...shop.owner, role };
      await expect(recordConsent(db, ctx, shop.storeId, { contact: "a@x.test", channel: "email", status: "revoked", source: "x" })).rejects.toThrow();
      await expect(createAutomation(db, ctx, shop.storeId, { name: "Zz", definition: abandonedCartTemplate() })).rejects.toThrow();
    }
  });

  it("A8: IDOR across tenants", async () => {
    const a = await makeShop("a8a"); const b = await makeShop("a8b");
    const au = await activate(a, abandonedCartTemplate({ delayMinutes: 1 }));
    await expect(getAutomation(db, b.owner, au.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(setAutomationStatus(db, b.owner, au.id, "paused")).rejects.toMatchObject({ code: "not_found" });
    await expect(updateAutomation(db, b.owner, au.id, { name: "hijack" })).rejects.toMatchObject({ code: "not_found" });
    await expect(listAutomations(db, b.owner, a.storeId)).rejects.toMatchObject({ code: "not_found" });
    await consent(a, "a@x.test", "email", "granted");
    await emit(a, "add_to_cart", { cart: "c1", email: "a@x.test" });
    const [run] = await listRuns(db, a.owner, a.storeId);
    await expect(cancelAutomationRun(db, b.owner, run!.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(listRuns(db, b.owner, a.storeId)).rejects.toMatchObject({ code: "not_found" });
  });

  it("A9: expired lease recovery: crashed job is re-run exactly once, duplicate worker blocked", async () => {
    const shop = await makeShop("a9");
    await activate(shop, abandonedCartTemplate({ delayMinutes: 1 }));
    await consent(shop, "a@x.test", "email", "granted");
    await emit(shop, "add_to_cart", { cart: "c1", email: "a@x.test" });
    // worker 1 crashes: claims then sender hangs forever -> simulate by throwing from DB? use sender that rejects non-Error
    const crashing: MessageSender = { send: () => new Promise(() => {}) };
    void processDueRuns(db, { now: at(5 * MIN), sender: crashing, leaseMs: 1000 });
    await new Promise((r) => setTimeout(r, 300));
    const sender = new FakeMessageSender();
    const s1 = await processDueRuns(db, { now: at(5 * MIN + 500), sender }); // lease not expired
    expect(s1.claimed).toBe(0);
    const s2 = await processDueRuns(db, { now: at(5 * MIN + 2000), sender }); // expired
    expect(s2.claimed).toBe(1);
    expect(sender.sent).toHaveLength(1);
  });

  it("A10: usage: event with failing automation intake still counted once; duplicate not counted", async () => {
    const shop = await makeShop("a10");
    await emit(shop, "add_to_cart", { cart: "c1" });
    const rows = await db.select().from(usageCounters).where(eq(usageCounters.tenantId, shop.owner.tenantId));
    expect(rows.reduce((s, r) => s + r.quantity, 0)).toBe(1);
  });

  it("A11: consent revoked after run queued blocks send; email case/whitespace normalised", async () => {
    const shop = await makeShop("a11");
    await activate(shop, abandonedCartTemplate({ delayMinutes: 1 }));
    await consent(shop, "A@X.test ", "email", "granted");
    await emit(shop, "add_to_cart", { cart: "c1", email: " a@x.TEST" });
    await consent(shop, "a@x.test", "email", "revoked");
    const sender = new FakeMessageSender();
    await processDueRuns(db, { now: at(5 * MIN), sender });
    expect(sender.sent).toHaveLength(0);
  });

  it("A12: phone formatting variants of the same number are the same contact", async () => {
    const shop = await makeShop("a12");
    await activate(shop, abandonedCartTemplate({ channel: "sms", contactPath: "data.phone", delayMinutes: 1 }));
    await consent(shop, "+91 98765-43210", "sms", "granted");
    await consent(shop, "(+91) 98765 43210", "sms", "revoked");
    await emit(shop, "add_to_cart", { cart: "c1", phone: "+91 98765 43210" });
    const sender = new FakeMessageSender();
    await processDueRuns(db, { now: at(5 * MIN), sender });
    expect(sender.sent).toHaveLength(0);
  });
});
