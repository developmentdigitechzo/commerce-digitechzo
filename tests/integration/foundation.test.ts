import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, memberships } from "@/server/db/schema";
import { resolveSession, signIn, signOut, signUp } from "@/server/modules/accounts";
import { createNativeStore, getStore, listStores, publishStore, publishBlockers } from "@/server/modules/stores";
import {
  connectCustomStore,
  disconnectIntegration,
  getStoreIntegration,
  reconnectIntegration,
  rotateServerKey,
} from "@/server/modules/integrations";
import { ingestEvent, listRecentEvents } from "@/server/modules/events";
import { DomainError } from "@/server/modules/errors";
import { eventBody, freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };

describe("accounts", () => {
  it("sign-up creates tenant + owner membership and a working session", async () => {
    const t = await makeTenant(db, "acct");
    expect(t.role).toBe("owner");
    const rows = await db.select().from(memberships).where(eq(memberships.tenantId, t.tenantId));
    expect(rows).toHaveLength(1);
  });

  it("rejects duplicate email (case-insensitive)", async () => {
    const t = await makeTenant(db, "dup");
    await expect(
      signUp(db, { name: "X", email: t.email.toUpperCase(), password: "another-long-pass", organizationName: "Y" }),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("validates sign-up fields", async () => {
    await expect(
      signUp(db, { name: "", email: "bad", password: "short", organizationName: "" }),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("sign-in fails with a generic message and succeeds with the right password", async () => {
    const t = await makeTenant(db, "login");
    await expect(signIn(db, { email: t.email, password: "wrong-password!" })).rejects.toMatchObject({
      code: "unauthenticated",
      message: "The email or password is incorrect.",
    });
    await expect(signIn(db, { email: "nobody@example.test", password: "whatever-pass" })).rejects.toMatchObject({
      message: "The email or password is incorrect.",
    });
    const s = await signIn(db, { email: t.email, password: "correct-horse-battery" });
    const info = await resolveSession(db, s.token);
    expect(info?.context?.tenantId).toBe(t.tenantId);
  });

  it("sign-out invalidates the session; garbage tokens resolve to null", async () => {
    const t = await makeTenant(db, "logout");
    await signOut(db, t.token);
    expect(await resolveSession(db, t.token)).toBeNull();
    expect(await resolveSession(db, "")).toBeNull();
    expect(await resolveSession(db, "x".repeat(500))).toBeNull();
  });

  it("revoked membership removes tenant context immediately", async () => {
    const t = await makeTenant(db, "revoke");
    await db.update(memberships).set({ status: "revoked" }).where(eq(memberships.userId, t.userId));
    const info = await resolveSession(db, t.token);
    expect(info?.user.id).toBe(t.userId);
    expect(info?.context).toBeNull();
  });
});

describe("native store (Create a New Store)", () => {
  it("creates a draft store with valid profile and audits it", async () => {
    const t = await makeTenant(db, "native");
    const store = await createNativeStore(db, t, profile);
    expect(store.status).toBe("draft");
    expect(store.mode).toBe("native");
    const audit = await db.select().from(auditLogs).where(eq(auditLogs.targetId, store.id));
    expect(audit.map((a) => a.action)).toContain("store.created");
  });

  it("rejects invalid country/currency/timezone with field errors", async () => {
    const t = await makeTenant(db, "nativebad");
    const err = await createNativeStore(db, t, {
      name: "A",
      country: "XX",
      currency: "ZZZ",
      timezone: "Mars/Base",
    }).catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect(Object.keys(err.fieldErrors)).toEqual(expect.arrayContaining(["name", "country", "currency", "timezone"]));
  });

  it("cannot publish while mandatory setup is incomplete", async () => {
    const t = await makeTenant(db, "publish");
    const store = await createNativeStore(db, t, profile);
    expect(publishBlockers(store).length).toBeGreaterThan(0);
    await expect(publishStore(db, t, store.id)).rejects.toMatchObject({ code: "validation" });
    expect((await getStore(db, t, store.id)).status).toBe("draft");
  });

  it("staff role cannot create stores (server-side authorization)", async () => {
    const t = await makeTenant(db, "staff");
    await expect(createNativeStore(db, { ...t, role: "staff" }, profile)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("connected store (Connect Existing Store) + event intake", () => {
  it("issues credentials once and waits for the first event", async () => {
    const t = await makeTenant(db, "conn");
    const res = await connectCustomStore(db, t, { name: "Shop", websiteUrl: "https://shop.example.com/path" });
    expect(res.secret).toMatch(/^dtz_sk_/);
    expect(res.store.status).toBe("pending_connection");
    expect(res.store.websiteUrl).toBe("https://shop.example.com");
    expect(res.integration.status).toBe("authorization_pending");
  });

  it("rejects non-https websites", async () => {
    const t = await makeTenant(db, "connbad");
    await expect(
      connectCustomStore(db, t, { name: "Shop", websiteUrl: "http://shop.example.com" }),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("first valid event connects integration and activates store; duplicates are idempotent", async () => {
    const t = await makeTenant(db, "ingest");
    const { secret, store } = await connectCustomStore(db, t, { name: "Shop S", websiteUrl: "https://s.example.com" });
    const body = eventBody({ event_id: "order-1001-created", event_name: "order_created" });

    const first = await ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: body });
    expect(first).toMatchObject({ ok: true, status: "accepted" });
    const second = await ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: body });
    expect(second).toMatchObject({ ok: true, status: "duplicate" });

    const events = await listRecentEvents(db, t, store.id);
    expect(events).toHaveLength(1);
    expect((await getStoreIntegration(db, t, store.id))?.status).toBe("connected");
    expect((await getStore(db, t, store.id)).status).toBe("active");
  });

  it("concurrent duplicate deliveries store exactly one event", async () => {
    const t = await makeTenant(db, "race");
    const { secret, store } = await connectCustomStore(db, t, { name: "Shop S", websiteUrl: "https://r.example.com" });
    const body = eventBody({ event_id: "same-id" });
    const results = await Promise.all(
      Array.from({ length: 5 }, () => ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: body })),
    );
    expect(results.filter((r) => r.ok && r.status === "accepted")).toHaveLength(1);
    expect(await listRecentEvents(db, t, store.id)).toHaveLength(1);
  });

  it("rejects bad keys, bad JSON, schema violations, body-supplied store ids, future and huge events", async () => {
    const t = await makeTenant(db, "reject");
    const { secret } = await connectCustomStore(db, t, { name: "Shop S", websiteUrl: "https://x.example.com" });
    const auth = `Bearer ${secret}`;
    expect(await ingestEvent(db, { authorization: null, rawBody: eventBody() })).toMatchObject({ httpStatus: 401 });
    expect(await ingestEvent(db, { authorization: "Bearer dtz_sk_nope", rawBody: eventBody() })).toMatchObject({
      httpStatus: 401,
    });
    expect(await ingestEvent(db, { authorization: auth, rawBody: "{not json" })).toMatchObject({ httpStatus: 400 });
    expect(await ingestEvent(db, { authorization: auth, rawBody: eventBody({ event_name: "drop_tables" }) })).toMatchObject({
      httpStatus: 400,
      code: "invalid_event",
    });
    expect(
      await ingestEvent(db, { authorization: auth, rawBody: eventBody({ store_id: "someone-else" }) }),
    ).toMatchObject({ httpStatus: 400 });
    expect(
      await ingestEvent(db, {
        authorization: auth,
        rawBody: eventBody({ occurred_at: new Date(Date.now() + 3600_000).toISOString() }),
      }),
    ).toMatchObject({ httpStatus: 400 });
    expect(
      await ingestEvent(db, { authorization: auth, rawBody: eventBody({ data: { blob: "x".repeat(40_000) } }) }),
    ).toMatchObject({ httpStatus: 413 });
  });

  it("rotating the key revokes the old one", async () => {
    const t = await makeTenant(db, "rotate");
    const { secret, store } = await connectCustomStore(db, t, { name: "Shop S", websiteUrl: "https://k.example.com" });
    const { secret: next } = await rotateServerKey(db, t, store.id);
    expect(await ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: eventBody() })).toMatchObject({
      httpStatus: 401,
    });
    expect(await ingestEvent(db, { authorization: `Bearer ${next}`, rawBody: eventBody() })).toMatchObject({
      ok: true,
    });
  });

  it("disconnect blocks events; reconnect issues a new key and reconnects on the next event", async () => {
    const t = await makeTenant(db, "disc");
    const { secret, store } = await connectCustomStore(db, t, { name: "Shop S", websiteUrl: "https://d.example.com" });
    await ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: eventBody() });
    await disconnectIntegration(db, t, store.id);
    expect((await getStore(db, t, store.id)).status).toBe("pending_connection");
    expect(await ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: eventBody() })).toMatchObject({
      httpStatus: 401,
    });
    // Disconnecting twice is an invalid transition, not a silent success.
    await expect(disconnectIntegration(db, t, store.id)).rejects.toMatchObject({ code: "invalid_transition" });

    const { secret: fresh } = await reconnectIntegration(db, t, store.id);
    expect((await getStoreIntegration(db, t, store.id))?.status).toBe("authorization_pending");
    await ingestEvent(db, { authorization: `Bearer ${fresh}`, rawBody: eventBody() });
    expect((await getStoreIntegration(db, t, store.id))?.status).toBe("connected");
    expect((await getStore(db, t, store.id)).status).toBe("active");
  });
});

describe("tenant isolation (P0)", () => {
  it("tenant B cannot list, read, mutate or see events of tenant A's store", async () => {
    const a = await makeTenant(db, "iso-a");
    const b = await makeTenant(db, "iso-b");
    const native = await createNativeStore(db, a, profile);
    const { secret, store: connected } = await connectCustomStore(db, a, {
      name: "A shop",
      websiteUrl: "https://a.example.com",
    });
    await ingestEvent(db, { authorization: `Bearer ${secret}`, rawBody: eventBody() });

    expect(await listStores(db, b)).toHaveLength(0);
    for (const id of [native.id, connected.id]) {
      await expect(getStore(db, b, id)).rejects.toMatchObject({ code: "not_found" });
      await expect(publishStore(db, b, id)).rejects.toMatchObject({ code: "not_found" });
      await expect(listRecentEvents(db, b, id)).rejects.toMatchObject({ code: "not_found" });
      await expect(getStoreIntegration(db, b, id)).rejects.toMatchObject({ code: "not_found" });
      await expect(rotateServerKey(db, b, id)).rejects.toMatchObject({ code: "not_found" });
      await expect(disconnectIntegration(db, b, id)).rejects.toMatchObject({ code: "not_found" });
    }
    // A's data is untouched.
    expect((await getStoreIntegration(db, a, connected.id))?.status).toBe("connected");
    expect(await listRecentEvents(db, a, connected.id)).toHaveLength(1);
  });

  it("an API key can only write into its own store, regardless of body content", async () => {
    const a = await makeTenant(db, "key-a");
    const b = await makeTenant(db, "key-b");
    const { secret: keyA, store: storeA } = await connectCustomStore(db, a, {
      name: "Shop A",
      websiteUrl: "https://ka.example.com",
    });
    const { store: storeB } = await connectCustomStore(db, b, { name: "Shop B", websiteUrl: "https://kb.example.com" });
    await ingestEvent(db, { authorization: `Bearer ${keyA}`, rawBody: eventBody() });
    expect(await listRecentEvents(db, a, storeA.id)).toHaveLength(1);
    expect(await listRecentEvents(db, b, storeB.id)).toHaveLength(0);
  });

  it("malformed ids are treated as not found (no DB error leak)", async () => {
    const a = await makeTenant(db, "badid");
    await expect(getStore(db, a, "../../etc/passwd")).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("store public address", () => {
  it("gives each native store a unique slug, even for identical names across tenants", async () => {
    const { createNativeStore, getPublicStoreBySlug } = await import("@/server/modules/stores");
    const a = await makeTenant(db, "slugA");
    const b = await makeTenant(db, "slugB");
    const p = { name: "Same Name Shop", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
    const [s1, s2, s3] = [await createNativeStore(db, a, p), await createNativeStore(db, b, p), await createNativeStore(db, b, p)];
    expect(new Set([s1.slug, s2.slug, s3.slug]).size).toBe(3);
    expect(s1.slug).toBe("same-name-shop");
    expect((await getPublicStoreBySlug(db, s2.slug!.toUpperCase()))?.id).toBe(s2.id);
    expect(await getPublicStoreBySlug(db, "does-not-exist")).toBeNull();
  });
  it("connected stores have no public slug and are not publicly resolvable", async () => {
    const t = await makeTenant(db, "slugC");
    const { store } = await connectCustomStore(db, t, { name: "Linked Shop", websiteUrl: "https://l.example.com" });
    expect(store.slug).toBeNull();
  });
});
