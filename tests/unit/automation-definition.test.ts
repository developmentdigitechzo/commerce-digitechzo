import { describe, expect, it } from "vitest";
import {
  abandonedCartTemplate,
  computeRunKey,
  conditionsPass,
  normalizeContact,
  parseDefinition,
  readPath,
  stopMatches,
  triggerMatches,
} from "@/server/modules/automation-definition";
import { backoffMs } from "@/server/modules/automation-engine";
import { FakeMessageSender } from "@/server/modules/message-sender";

const action = { type: "action", action: "record_task", title: "Call customer" };
const base = { version: 1, trigger: { events: ["checkout_started"] }, steps: [action] };

describe("definition validation", () => {
  it("accepts a minimal definition and applies defaults", () => {
    const r = parseDefinition(base);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.conditions).toEqual([]);
      expect(r.data.stop).toEqual([]);
      expect(r.data.dedupeBy).toEqual([]);
    }
  });

  it.each([
    ["unknown trigger event", { ...base, trigger: { events: ["not_an_event"] } }],
    ["no trigger events", { ...base, trigger: { events: [] } }],
    ["duplicate trigger events", { ...base, trigger: { events: ["add_to_cart", "add_to_cart"] } }],
    ["no steps", { ...base, steps: [] }],
    ["delay only", { ...base, steps: [{ type: "delay", seconds: 60 }] }],
    ["ends with delay", { ...base, steps: [action, { type: "delay", seconds: 60 }] }],
    ["delay > 30 days", { ...base, steps: [{ type: "delay", seconds: 31 * 86400 }, action] }],
    ["zero delay", { ...base, steps: [{ type: "delay", seconds: 0 }, action] }],
    ["unknown action", { ...base, steps: [{ type: "action", action: "launch_rocket" }] }],
    ["too many steps", { ...base, steps: Array.from({ length: 11 }, () => action) }],
    ["unknown top-level key", { ...base, extra: 1 }],
    ["bad path root", { ...base, conditions: [{ path: "__proto__.x", op: "exists" }] }],
    ["bad path root 2", { ...base, conditions: [{ path: "secrets.token", op: "exists" }] }],
    ["gt needs a number", { ...base, conditions: [{ path: "data.total", op: "gt", value: "5" }] }],
    ["stop with unknown event", { ...base, stop: [{ event: "nope", matchOn: ["cart_id"] }] }],
    ["stop without matchOn", { ...base, stop: [{ event: "order_created", matchOn: [] }] }],
    ["bad channel", { ...base, steps: [{ type: "action", action: "send_message", channel: "pigeon", contactPath: "data.email", template: "t" }] }],
    ["bad template key", { ...base, steps: [{ type: "action", action: "send_message", channel: "email", contactPath: "data.email", template: "has space" }] }],
  ])("rejects %s", (_name, def) => {
    expect(parseDefinition(def).success).toBe(false);
  });

  it("defaults send_message purpose to marketing", () => {
    const r = parseDefinition({
      ...base,
      steps: [{ type: "action", action: "send_message", channel: "email", contactPath: "data.email", template: "t" }],
    });
    expect(r.success && r.data.steps[0]).toMatchObject({ purpose: "marketing" });
  });
});

describe("conditions and matching (pure)", () => {
  const payload = { subject: { cart_id: "c1", customer_id: "u1" }, data: { total: 120, email: "a@b.test", tier: "gold", n: { x: 1 } } };
  const def = (conditions: unknown[]) => {
    const r = parseDefinition({ ...base, conditions });
    if (!r.success) throw new Error("bad test def");
    return r.data;
  };

  it("evaluates comparisons; all conditions must pass", () => {
    expect(conditionsPass(def([{ path: "data.total", op: "gte", value: 100 }, { path: "data.tier", op: "eq", value: "gold" }]), payload)).toBe(true);
    expect(conditionsPass(def([{ path: "data.total", op: "gt", value: 120 }]), payload)).toBe(false);
    expect(conditionsPass(def([{ path: "data.tier", op: "in", value: ["silver", "gold"] }]), payload)).toBe(true);
    expect(conditionsPass(def([{ path: "data.tier", op: "neq", value: "gold" }]), payload)).toBe(false);
    expect(conditionsPass(def([{ path: "data.missing", op: "not_exists" }, { path: "data.n.x", op: "exists" }]), payload)).toBe(true);
    expect(conditionsPass(def([{ path: "data.tier", op: "lt", value: 5 }]), payload)).toBe(false); // type-safe
  });

  it("readPath only reads own properties", () => {
    expect(readPath(payload, "data.constructor")).toBeUndefined();
    expect(readPath(payload, "data.n.x")).toBe(1);
    expect(readPath(null, "data.x")).toBeUndefined();
  });

  it("trigger matching and per-cart run key", () => {
    const d = abandonedCartTemplate();
    expect(triggerMatches(d, "add_to_cart")).toBe(true);
    expect(triggerMatches(d, "product_viewed")).toBe(false);
    expect(computeRunKey(d, payload)).toBe("cart_id=c1");
    expect(computeRunKey(d, { subject: {}, data: {} })).toBe("cart_id=-");
    expect(computeRunKey(def([]), payload)).toBeNull();
  });

  it("stop matches on ANY shared subject id and never on a missing id", () => {
    const stop = { event: "order_created" as const, matchOn: ["cart_id" as const, "customer_id" as const] };
    const ev = (subject: object) => ({ name: "order_created", payload: { subject } });
    expect(stopMatches(stop, ev({ cart_id: "c1" }), payload)).toBe(true);
    expect(stopMatches(stop, ev({ customer_id: "u1" }), payload)).toBe(true);
    expect(stopMatches(stop, ev({ cart_id: "other", customer_id: "other" }), payload)).toBe(false);
    expect(stopMatches(stop, { name: "payment_completed", payload: { subject: { cart_id: "c1" } } }, payload)).toBe(false);
    expect(stopMatches(stop, ev({ cart_id: "c1" }), { subject: {}, data: {} })).toBe(false);
  });

  it("normalises contacts per channel", () => {
    expect(normalizeContact("email", "  Foo@Bar.TEST ")).toBe("foo@bar.test");
    expect(normalizeContact("email", "nope")).toBeNull();
    expect(normalizeContact("whatsapp", "+91 98765-43210")).toBe("+919876543210");
    expect(normalizeContact("sms", "12")).toBeNull();
    expect(normalizeContact("email", 42)).toBeNull();
  });
});

describe("abandoned-cart template", () => {
  it("is a valid definition: trigger -> delay -> send_message, stopped by purchase", () => {
    const d = abandonedCartTemplate({ delayMinutes: 45 });
    expect(parseDefinition(d).success).toBe(true);
    expect(d.trigger.events).toEqual(["add_to_cart", "checkout_started"]);
    expect(d.steps[0]).toEqual({ type: "delay", seconds: 2700 });
    expect(d.steps[1]).toMatchObject({ action: "send_message", purpose: "marketing" });
    expect(d.stop.map((s) => s.event)).toEqual(["order_created", "payment_completed"]);
  });
});

describe("helpers", () => {
  it("backoff doubles and is capped", () => {
    expect([1, 2, 3].map((a) => backoffMs(a, 1000))).toEqual([1000, 2000, 4000]);
    expect(backoffMs(50)).toBe(3_600_000);
  });
  it("fake sender dedupes on idempotency key", async () => {
    const s = new FakeMessageSender();
    const m = { tenantId: "t", storeId: "s", channel: "email", to: "a@b.test", template: "x", purpose: "marketing", idempotencyKey: "k" } as const;
    await s.send(m);
    await s.send(m);
    expect(s.sent).toHaveLength(1);
  });
});
