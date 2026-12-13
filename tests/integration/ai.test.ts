import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { aiUsage } from "@/server/db/schema";
import { AiService, getUsageSummary, setAiLimits } from "@/server/ai/service";
import { addPricing } from "@/server/ai/pricing";
import { FakeProvider } from "@/server/ai/providers/fake";
import { CircuitBreaker, type RoutingConfig } from "@/server/ai/router";
import { redact } from "@/server/ai/redact";
import { createNativeStore } from "@/server/modules/stores";
import { freshDb, makeTenant } from "../helpers";

const routing: RoutingConfig = { version: "test-1", preferences: { default: ["a", "b"] }, maxFallbacks: 1 };
const noSleep = async () => {};
let n = 0;
const req = (over: Record<string, unknown> = {}) => ({
  requestId: `r-${++n}-${Math.random().toString(36).slice(2)}`,
  featureKey: "product_description",
  taskType: "product_content" as const,
  messages: [{ role: "user" as const, content: "Write a short description for a blue hijab." }],
  ...over,
});

async function setup(providers: FakeProvider[] = [new FakeProvider("a"), new FakeProvider("b")], extra = {}) {
  const db = await freshDb();
  const ctx = await makeTenant(db);
  for (const p of providers) {
    for (const m of p.models) {
      await addPricing(db, {
        provider: p.id,
        model: m.model,
        inputMicrosPerMTok: 1_000_000,
        outputMicrosPerMTok: 2_000_000,
        currency: "TST",
        effectiveFrom: new Date("2020-01-01"),
        verificationNote: "test fixture, not a real price",
      });
    }
  }
  const ai = new AiService(db, { providers, routing, sleep: noSleep, ...extra });
  return { db, ctx, ai, providers };
}
const rows = (db: Db, tenantId: string) => db.select().from(aiUsage).where(eq(aiUsage.tenantId, tenantId));

describe("AI gateway", () => {
  it("routes a request, meters it, and records an ESTIMATED cost", async () => {
    const { db, ctx, ai } = await setup();
    const r = await ai.invoke(ctx, req({ storeId: undefined }));
    expect(r.provider).toBe("a");
    expect(r.costBasis).toBe("estimated");
    expect(r.costEstimateMicros).toBeGreaterThan(0);
    const [row] = await rows(db, ctx.tenantId);
    expect(row).toMatchObject({ status: "succeeded", provider: "a", userId: ctx.userId, featureKey: "product_description" });
    expect(row!.costActualMicros).toBeNull();
    const sum = await getUsageSummary(db, ctx);
    expect(sum.costEstimateMicros).toBeGreaterThan(0);
    expect(sum.costReconciledMicros).toBe(0);
    expect(sum.pendingReconciliationCount).toBe(1);
  });

  it("is idempotent: replaying a request id never calls the provider or meters twice", async () => {
    const { db, ctx, ai, providers } = await setup();
    const q = req();
    await ai.invoke(ctx, q);
    await expect(ai.invoke(ctx, q)).rejects.toMatchObject({ code: "conflict" });
    expect(providers[0]!.calls).toHaveLength(1);
    expect(await rows(db, ctx.tenantId)).toHaveLength(1);
  });

  it("retries transient errors with backoff on the same provider, then succeeds", async () => {
    const a = new FakeProvider("a", { script: [{ error: ["rate_limited", "429"] }, { error: ["transient", "503"] }] });
    const { db, ctx, ai } = await setup([a, new FakeProvider("b")]);
    const r = await ai.invoke(ctx, req());
    expect(r.provider).toBe("a");
    expect(a.calls).toHaveLength(3);
    const [row] = await rows(db, ctx.tenantId);
    expect(row!.attempts).toBe(3);
  });

  it("falls back once after retries are exhausted and records both providers", async () => {
    const a = new FakeProvider("a", { script: Array(3).fill({ error: ["transient", "down"] }) });
    const b = new FakeProvider("b");
    const { db, ctx, ai } = await setup([a, b]);
    const r = await ai.invoke(ctx, req());
    expect(r).toMatchObject({ provider: "b", fallbackUsed: true });
    const [row] = await rows(db, ctx.tenantId);
    expect(row).toMatchObject({ fallbackFrom: "a", fallbackTo: "b", status: "succeeded" });
  });

  it("does not fall back on permanent/policy errors and records a failed, non-billable row", async () => {
    const a = new FakeProvider("a", { script: [{ error: ["policy", "blocked"] }] });
    const b = new FakeProvider("b");
    const { db, ctx, ai } = await setup([a, b]);
    await expect(ai.invoke(ctx, req())).rejects.toMatchObject({ code: "unavailable" });
    expect(b.calls).toHaveLength(0);
    const [row] = await rows(db, ctx.tenantId);
    expect(row).toMatchObject({ status: "failed", errorCategory: "policy", inputUnits: 0, outputUnits: 0, reservedUnits: 0 });
  });

  it("times out a hung provider and records timed_out", async () => {
    const a = new FakeProvider("a", { script: [{ hang: true }] });
    const { db, ctx, ai } = await setup([a], { timeoutMs: 20, maxRetries: 0, routing: { ...routing, preferences: { default: ["a"] } } });
    await expect(ai.invoke(ctx, req())).rejects.toMatchObject({ code: "unavailable" });
    expect((await rows(db, ctx.tenantId))[0]!.status).toBe("timed_out");
  });

  it("rejects malformed provider responses instead of reporting success", async () => {
    const bad = new FakeProvider("a", { script: [{ ok: "" }] });
    const { db, ctx, ai } = await setup([bad], { maxRetries: 0, routing: { ...routing, preferences: { default: ["a"] } } });
    await expect(ai.invoke(ctx, req())).rejects.toMatchObject({ code: "unavailable" });
    expect((await rows(db, ctx.tenantId))[0]!.status).toBe("failed");
  });

  it("enforces the monthly cap server-side and never silently becomes overage", async () => {
    const { db, ctx, ai, providers } = await setup();
    await setAiLimits(db, ctx, { monthlyUnitCap: 1500, alertThresholdPct: 80 });
    await ai.invoke(ctx, req({ maxOutputTokens: 100 })); // reserves ~ small, fits
    await expect(ai.invoke(ctx, req({ maxOutputTokens: 1500 }))).rejects.toMatchObject({ code: "limit_reached" });
    expect(providers[0]!.calls).toHaveLength(1); // blocked request never reached a provider
    const statuses = (await rows(db, ctx.tenantId)).map((r) => r.status).sort();
    expect(statuses).toEqual(["rejected", "succeeded"]);
  });

  it("concurrent requests cannot jointly exceed the cap", async () => {
    const { db, ctx, ai } = await setup();
    await setAiLimits(db, ctx, { monthlyUnitCap: 1200, alertThresholdPct: 80 });
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => ai.invoke(ctx, req({ maxOutputTokens: 500 }))),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    expect(ok).toBeLessThanOrEqual(2); // 2 * ~515 reserved <= 1200 < 3 * 515
    const sum = await getUsageSummary(db, ctx);
    expect(sum.totalUnits).toBeLessThanOrEqual(1200);
  });

  it("honours a per-request cost ceiling (and an unknown price cannot prove it)", async () => {
    const { db, ctx, ai } = await setup();
    await expect(ai.invoke(ctx, req({ maxCostMicros: 0 }))).rejects.toMatchObject({ code: "limit_reached" });
    expect((await rows(db, ctx.tenantId))[0]).toMatchObject({ status: "rejected", errorCategory: "cost_ceiling" });
  });

  it("routes only to providers approved for the data sensitivity and with required capabilities", async () => {
    const strict = new FakeProvider("a", { approvedSensitivity: ["public"] });
    const b = new FakeProvider("b");
    const { ctx, ai } = await setup([strict, b]);
    const r = await ai.invoke(ctx, req({ dataSensitivity: "customer_data" }));
    expect(r.provider).toBe("b");
    expect(strict.calls).toHaveLength(0);
    const s = await ai.invoke(ctx, req({ requiredCapabilities: ["structured_output"] }));
    expect(s.model).toBe("b-large");
  });

  it("circuit breaker and kill switch remove a provider from routing", async () => {
    const breaker = new CircuitBreaker(2, 60_000);
    const a = new FakeProvider("a", { script: Array(6).fill({ error: ["transient", "x"] }) });
    const b = new FakeProvider("b");
    const { ctx, ai } = await setup([a, b], { breaker, maxRetries: 0 });
    await ai.invoke(ctx, req()); // a fails -> b
    await ai.invoke(ctx, req()); // a fails -> breaker opens
    const calls = a.calls.length;
    await ai.invoke(ctx, req());
    expect(a.calls.length).toBe(calls); // skipped while open
    breaker.disable("b");
    await expect(ai.invoke(ctx, req())).rejects.toMatchObject({ code: "unavailable" });
  });

  it("no eligible provider is a recoverable error with a durable rejected row", async () => {
    const { db, ctx, ai } = await setup([new FakeProvider("a", { approvedSensitivity: ["public"] })]);
    await expect(ai.invoke(ctx, req({ dataSensitivity: "customer_data" }))).rejects.toMatchObject({ code: "unavailable" });
    expect((await rows(db, ctx.tenantId))[0]).toMatchObject({ status: "rejected", errorCategory: "no_eligible_provider" });
  });

  it("redacts secrets and card numbers before they reach the provider", async () => {
    const { ctx, ai, providers } = await setup();
    await ai.invoke(
      ctx,
      req({ messages: [{ role: "user", content: "key dtz_sk_abcDEF123456 card 4242 4242 4242 4242 order 12345" }] }),
    );
    const sent = providers[0]!.calls[0]!.messages[0]!.content;
    expect(sent).not.toContain("dtz_sk_");
    expect(sent).not.toContain("4242");
    expect(sent).toContain("12345");
    expect(redact("4111111111111112").text).toContain("4111111111111112"); // fails Luhn: not a card
  });

  it("prompts and outputs are never written to the ledger", async () => {
    const { db, ctx, ai } = await setup();
    await ai.invoke(ctx, req({ messages: [{ role: "user", content: "TOP-SECRET-MARKER" }] }));
    const dump = JSON.stringify(await rows(db, ctx.tenantId));
    expect(dump).not.toContain("TOP-SECRET-MARKER");
    expect(dump).not.toContain("echo:");
  });

  it("enforces permissions server-side and tenant isolation of usage and stores", async () => {
    const { db, ctx, ai } = await setup();
    const other = await makeTenant(db, "other");
    await ai.invoke(ctx, req());
    expect((await getUsageSummary(db, other)).requests.succeeded).toBe(0);
    expect((await getUsageSummary(db, ctx)).requests.succeeded).toBe(1);
    const foreignStore = await createNativeStore(db, other, { name: "Other Shop", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
    await expect(ai.invoke(ctx, req({ storeId: foreignStore.id }))).rejects.toMatchObject({ code: "not_found" });
    await expect(ai.invoke({ ...ctx, role: "staff" }, req())).rejects.toMatchObject({ code: "forbidden" });
    await expect(setAiLimits(db, { ...ctx, role: "manager" }, { monthlyUnitCap: 1, alertThresholdPct: 80 })).rejects.toMatchObject({ code: "forbidden" });
    await expect(getUsageSummary(db, { ...ctx, role: "staff" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("validates requests and flags the alert threshold", async () => {
    const { db, ctx, ai } = await setup();
    await expect(ai.invoke(ctx, req({ requestId: "bad id!" }))).rejects.toMatchObject({ code: "validation" });
    await expect(ai.invoke(ctx, req({ messages: [] }))).rejects.toMatchObject({ code: "validation" });
    await setAiLimits(db, ctx, { monthlyUnitCap: 1000, alertThresholdPct: 1 });
    await ai.invoke(ctx, req({ maxOutputTokens: 50 }));
    expect((await getUsageSummary(db, ctx)).cap.thresholdReached).toBe(true);
  });
});
