/**
 * Pure automation definition model (no DB, no clock). Blueprint §7.1:
 * Trigger -> Conditions -> Delay -> Actions -> Stop conditions.
 *
 * Event payloads are `{ subject: {...}, data: {...} }` (see events.ts); condition/contact paths
 * are dotted paths into that object, restricted to the `subject.` and `data.` roots.
 */
import { z } from "zod";
import { EVENT_NAMES, type EventName } from "./event-names";
import { HHMM } from "./quiet-hours";

export const MAX_STEPS = 10;
export const MAX_DELAY_SECONDS = 30 * 24 * 60 * 60;
export const SUBJECT_FIELDS = ["customer_id", "order_id", "cart_id", "product_id"] as const;
export type SubjectField = (typeof SUBJECT_FIELDS)[number];
export const CHANNELS = ["email", "whatsapp", "sms"] as const;
export type Channel = (typeof CHANNELS)[number];

const eventName = z.enum(EVENT_NAMES, { message: `Use one of: ${EVENT_NAMES.join(", ")}` });

/** `data.total`, `subject.cart_id`, `data.customer.email`. */
const payloadPath = z
  .string()
  .max(100)
  .regex(/^(subject|data)(\.[A-Za-z_][A-Za-z0-9_]{0,39}){1,4}$/, "Use a path like data.email or subject.cart_id.");

const scalar = z.union([z.string().max(200), z.number().finite(), z.boolean()]);

export const conditionSchema = z.discriminatedUnion("op", [
  z.strictObject({ path: payloadPath, op: z.literal("exists") }),
  z.strictObject({ path: payloadPath, op: z.literal("not_exists") }),
  z.strictObject({ path: payloadPath, op: z.enum(["eq", "neq"]), value: scalar }),
  z.strictObject({ path: payloadPath, op: z.enum(["gt", "gte", "lt", "lte"]), value: z.number().finite() }),
  z.strictObject({ path: payloadPath, op: z.literal("in"), value: z.array(scalar).min(1).max(20) }),
]);
export type Condition = z.infer<typeof conditionSchema>;

export const stepSchema = z.union([
  z.strictObject({
    type: z.literal("delay"),
    seconds: z.number().int().min(1, "Delay must be at least 1 second.").max(MAX_DELAY_SECONDS, "Delay must be at most 30 days."),
  }),
  z.strictObject({
    type: z.literal("action"),
    action: z.literal("record_task"),
    title: z.string().trim().min(1).max(120),
  }),
  z.strictObject({
    type: z.literal("action"),
    action: z.literal("send_message"),
    channel: z.enum(CHANNELS),
    /** Where the recipient contact lives in the event payload. Never invented, never guessed. */
    contactPath: payloadPath,
    /** Approved template key; the provider adapter maps it to a real template. */
    template: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._-]+$/, "Use letters, numbers and . _ - only."),
    purpose: z.enum(["marketing", "transactional"]).default("marketing"),
  }),
]);
export type Step = z.infer<typeof stepSchema>;

/** Stop when `event` arrives AFTER the trigger and shares ANY of `matchOn` subject ids with it. */
export const stopConditionSchema = z.strictObject({
  event: eventName,
  matchOn: z.array(z.enum(SUBJECT_FIELDS)).min(1).max(SUBJECT_FIELDS.length),
});
export type StopCondition = z.infer<typeof stopConditionSchema>;

/** Optional per-automation quiet hours, evaluated in the STORE's timezone when a send step is about to run. */
export const quietHoursSchema = z
  .strictObject({
    start: z.string().regex(HHMM, "Use 24-hour HH:MM, e.g. 21:00."),
    end: z.string().regex(HHMM, "Use 24-hour HH:MM, e.g. 09:00."),
    appliesTo: z.enum(["all", "marketing"]).default("all"),
  })
  .refine((q) => q.start !== q.end, { message: "Quiet hours must start and end at different times.", path: ["end"] });

export const definitionSchema = z
  .strictObject({
    version: z.literal(1),
    trigger: z.strictObject({ events: z.array(eventName).min(1).max(5) }),
    /** One run per automation per these subject ids (e.g. per cart) — prevents duplicate recovery. */
    dedupeBy: z.array(z.enum(SUBJECT_FIELDS)).max(SUBJECT_FIELDS.length).default([]),
    conditions: z.array(conditionSchema).max(10).default([]),
    steps: z.array(stepSchema).min(1).max(MAX_STEPS),
    stop: z.array(stopConditionSchema).max(10).default([]),
    quietHours: quietHoursSchema.optional(),
  })
  .superRefine((d, ctx) => {
    if (!d.steps.some((s) => s.type === "action")) {
      ctx.addIssue({ code: "custom", path: ["steps"], message: "Add at least one action step." });
    }
    if (d.steps[d.steps.length - 1]?.type === "delay") {
      ctx.addIssue({ code: "custom", path: ["steps"], message: "The last step must be an action, not a delay." });
    }
    if (new Set(d.trigger.events).size !== d.trigger.events.length) {
      ctx.addIssue({ code: "custom", path: ["trigger", "events"], message: "Trigger events must be unique." });
    }
  });
export type AutomationDefinition = z.output<typeof definitionSchema>;
export type AutomationDefinitionInput = z.input<typeof definitionSchema>;

export function parseDefinition(input: unknown) {
  return definitionSchema.safeParse(input);
}

/* --------------------------------------------------------------- pure evaluation */

export interface EventPayload {
  subject?: Partial<Record<SubjectField, string>>;
  data?: Record<string, unknown>;
}

/** Reads an own-property path; never walks the prototype chain. */
export function readPath(payload: unknown, path: string): unknown {
  let cur: unknown = payload;
  for (const key of path.split(".")) {
    if (cur === null || typeof cur !== "object" || !Object.hasOwn(cur, key)) return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

export function evaluateCondition(c: Condition, payload: unknown): boolean {
  const v = readPath(payload, c.path);
  switch (c.op) {
    case "exists":
      return v !== undefined && v !== null && v !== "";
    case "not_exists":
      return v === undefined || v === null || v === "";
    case "eq":
      return v === c.value;
    case "neq":
      return v !== c.value;
    case "in":
      return c.value.some((x) => x === v);
    case "gt":
      return typeof v === "number" && v > c.value;
    case "gte":
      return typeof v === "number" && v >= c.value;
    case "lt":
      return typeof v === "number" && v < c.value;
    case "lte":
      return typeof v === "number" && v <= c.value;
  }
}

export function conditionsPass(def: AutomationDefinition, payload: unknown): boolean {
  return def.conditions.every((c) => evaluateCondition(c, payload));
}

export function triggerMatches(def: AutomationDefinition, eventName: string): boolean {
  return (def.trigger.events as string[]).includes(eventName);
}

/**
 * Unique workflow key (Blueprint §7.3). Null when the definition does not dedupe. If a dedupe field
 * is missing from the event the key is still deterministic ("-"), so anonymous events cannot fan out.
 */
export function computeRunKey(def: AutomationDefinition, payload: EventPayload): string | null {
  if (def.dedupeBy.length === 0) return null;
  return def.dedupeBy.map((f) => `${f}=${payload.subject?.[f] ?? "-"}`).join("&");
}

/** Subject ids of the trigger that a stop event may be matched on (only fields actually present). */
export function stopMatchValues(stop: StopCondition, trigger: EventPayload): { field: SubjectField; value: string }[] {
  const out: { field: SubjectField; value: string }[] = [];
  for (const f of stop.matchOn) {
    const v = trigger.subject?.[f];
    if (typeof v === "string" && v.length > 0) out.push({ field: f, value: v });
  }
  return out;
}

/** True if `stopEvent` stops a run created from `trigger` under `stop`. */
export function stopMatches(
  stop: StopCondition,
  stopEvent: { name: string; payload: EventPayload },
  trigger: EventPayload,
): boolean {
  if (stopEvent.name !== stop.event) return false;
  return stopMatchValues(stop, trigger).some((m) => stopEvent.payload.subject?.[m.field] === m.value);
}

export function normalizeContact(channel: Channel, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (channel === "email") {
    const e = t.toLowerCase();
    return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
  }
  const p = t.replace(/[\s().-]/g, "");
  // One canonical form ("+" then digits) so an opt-out recorded as "9198..." also blocks "+9198...".
  return /^\+?[0-9]{7,15}$/.test(p) ? `+${p.replace(/^\+/, "")}` : null;
}

/* ------------------------------------------------------------------- templates */

/** Abandoned-cart recovery (Blueprint §7.2/§7.3): wait, then message unless the cart/customer purchased. */
export function abandonedCartTemplate(
  opts: { delayMinutes?: number; channel?: Channel; contactPath?: string; template?: string } = {},
): AutomationDefinition {
  return definitionSchema.parse({
    version: 1,
    trigger: { events: ["add_to_cart", "checkout_started"] satisfies EventName[] },
    dedupeBy: ["cart_id"],
    conditions: [
      { path: "subject.cart_id", op: "exists" },
      { path: opts.contactPath ?? "data.email", op: "exists" },
    ],
    steps: [
      { type: "delay", seconds: (opts.delayMinutes ?? 60) * 60 },
      {
        type: "action",
        action: "send_message",
        channel: opts.channel ?? "email",
        contactPath: opts.contactPath ?? "data.email",
        template: opts.template ?? "abandoned_cart_reminder",
        purpose: "marketing",
      },
    ],
    stop: [
      { event: "order_created", matchOn: ["cart_id", "customer_id"] },
      { event: "payment_completed", matchOn: ["cart_id", "customer_id"] },
    ],
  });
}
