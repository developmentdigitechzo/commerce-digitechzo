import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { apiKeys } from "@/server/db/schema";
import { signUp } from "@/server/modules/accounts";
import { createNativeStore } from "@/server/modules/stores";
import { connectCustomStore, disconnectIntegration, reconnectIntegration, rotateServerKey } from "@/server/modules/integrations";
import { ingestEvent } from "@/server/modules/events";
import { authLimiters } from "@/server/security/rate-limit";
import { eventBody, freshDb, makeTenant } from "../helpers";

async function connected() {
  const db = await freshDb();
  const ctx = await makeTenant(db);
  const issued = await connectCustomStore(db, ctx, { name: "Shop One", websiteUrl: "https://shop.example.com" });
  return { db, ctx, issued, auth: `Bearer ${issued.secret}` };
}

describe("hardening (review + bug-hunt regressions)", () => {
  it("poison payloads are a permanent 400, never a 5xx", async () => {
    const { db, auth } = await connected();
    for (const data of [{ a: "x\u0000y" }, { a: "\ud800" }, JSON.parse(`{${'"a":{'.repeat(25)}${"}".repeat(25)}}`)]) {
      const r = await ingestEvent(db, { authorization: auth, rawBody: eventBody({ data }) });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.httpStatus).toBe(400);
    }
  });

  it("replaying an accepted event after 30 days is still an idempotent duplicate", async () => {
    const { db, auth } = await connected();
    const body = eventBody({ event_id: "old-1" });
    const first = await ingestEvent(db, { authorization: auth, rawBody: body });
    expect(first.ok && first.status).toBe("accepted");
    const later = new Date(Date.now() + 40 * 24 * 3600 * 1000);
    const replay = await ingestEvent(db, { authorization: auth, rawBody: body, now: later });
    expect(replay.ok && replay.status).toBe("duplicate");
  });

  it("at most one active key exists; rotation keeps exactly one", async () => {
    const { db, ctx, issued } = await connected();
    await Promise.allSettled([rotateServerKey(db, ctx, issued.store.id), rotateServerKey(db, ctx, issued.store.id)]);
    const keys = await db.select().from(apiKeys).where(eq(apiKeys.integrationId, issued.integration.id));
    expect(keys.filter((k) => !k.revokedAt)).toHaveLength(1);
  });

  it("a key revoked by disconnect/reconnect cannot complete the new handshake", async () => {
    const { db, ctx, issued, auth } = await connected();
    await disconnectIntegration(db, ctx, issued.store.id);
    const fresh = await reconnectIntegration(db, ctx, issued.store.id);
    const old = await ingestEvent(db, { authorization: auth, rawBody: eventBody() });
    expect(old.ok).toBe(false);
    const ok = await ingestEvent(db, { authorization: `Bearer ${fresh.secret}`, rawBody: eventBody() });
    expect(ok.ok).toBe(true);
  });

  it("events are refused for a suspended tenant", async () => {
    const { db, ctx, auth } = await connected();
    const { tenants } = await import("@/server/db/schema");
    await db.update(tenants).set({ status: "suspended" }).where(eq(tenants.id, ctx.tenantId));
    const r = await ingestEvent(db, { authorization: auth, rawBody: eventBody() });
    expect(!r.ok && r.httpStatus).toBe(403);
  });

  it("per-key limit is applied by key id after the key resolves", async () => {
    const { db, auth } = await connected();
    const r = await ingestEvent(db, { authorization: auth, rawBody: eventBody(), allowKey: () => false });
    expect(!r.ok && r.httpStatus).toBe(429);
  });

  it("invisible (zero-width) names are rejected", async () => {
    const db = await freshDb();
    await expect(
      signUp(db, { name: "​", email: "z@example.test", password: "correct-horse-battery", organizationName: "Org" }),
    ).rejects.toMatchObject({ code: "validation" });
    const ctx = await makeTenant(db);
    await expect(
      createNativeStore(db, ctx, { name: "​​", country: "IN", currency: "INR", timezone: "Asia/Kolkata" }),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("sign-in throttle is per IP+email, so one attacker cannot lock a victim out from another IP", () => {
    for (let i = 0; i < 5; i++) authLimiters.perEmail.take(`9.9.9.9|victim@example.test`);
    expect(authLimiters.perEmail.take(`9.9.9.9|victim@example.test`)).toBe(false);
    expect(authLimiters.perEmail.take(`1.1.1.1|victim@example.test`)).toBe(true);
  });
});
