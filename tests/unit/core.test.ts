import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword, randomToken, sha256 } from "@/server/security/crypto";
import { RateLimiter } from "@/server/security/rate-limit";
import {
  canTransition,
  integrationTransitions,
  operationTransitions,
  orderTransitions,
  paymentTransitions,
  storeTransitions,
} from "@/server/modules/state-machines";
import { actions, can } from "@/server/tenancy/permissions";
import { integrationStatusMeta, operationStatusMeta, storeStatusMeta } from "@/lib/status";
import { integrationStatusEnum, operationStatusEnum, storeStatusEnum } from "@/server/db/schema";

describe("crypto", () => {
  it("hashes and verifies passwords; rejects wrong and malformed hashes", async () => {
    const h = await hashPassword("correct-horse-battery");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct-horse-battery", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
    expect(await verifyPassword("x", "not-a-hash")).toBe(false);
  });
  it("tokens are unique and hashes are deterministic", () => {
    expect(randomToken()).not.toBe(randomToken());
    expect(sha256("a")).toBe(sha256("a"));
  });
});

describe("state machines", () => {
  it("terminal states have no exits", () => {
    expect(operationTransitions.completed).toEqual([]);
    expect(operationTransitions.cancelled).toEqual([]);
    expect(storeTransitions.archived).toEqual([]);
  });
  it("rejects impossible transitions", () => {
    expect(canTransition(operationTransitions, "queued", "completed")).toBe(false);
    expect(canTransition(operationTransitions, "completed", "queued")).toBe(false);
    expect(canTransition(operationTransitions, "in_progress", "cancelled")).toBe(true);
    expect(canTransition(integrationTransitions, "not_connected", "connected")).toBe(false);
    expect(canTransition(storeTransitions, "archived", "active")).toBe(false);
    expect(canTransition(integrationTransitions, "authorization_pending", "connected")).toBe(true);
  });
  it("every DB status has a machine entry and UI metadata (label + icon)", () => {
    for (const s of integrationStatusEnum.enumValues) {
      expect(integrationTransitions[s]).toBeDefined();
      expect(integrationStatusMeta[s].label.length).toBeGreaterThan(0);
    }
    for (const s of operationStatusEnum.enumValues) {
      expect(operationTransitions[s]).toBeDefined();
      expect(operationStatusMeta[s].icon).toBeTruthy();
    }
    for (const s of storeStatusEnum.enumValues) {
      expect(storeTransitions[s]).toBeDefined();
      expect(storeStatusMeta[s].label).toBeTruthy();
    }
  });
});

describe("permissions", () => {
  it("owner can do everything; staff cannot manage integrations or read events", () => {
    for (const a of actions) expect(can("owner", a)).toBe(true);
    expect(can("staff", "integration.manage")).toBe(false);
    expect(can("staff", "events.read")).toBe(false);
    expect(can("analyst", "store.create")).toBe(false);
    expect(can("admin", "billing.manage")).toBe(false);
  });
  it("automation: owner/admin manage, manager/analyst read only, staff none", () => {
    expect(can("owner", "automation.manage")).toBe(true);
    expect(can("admin", "automation.manage") && can("admin", "automation.read")).toBe(true);
    expect(can("manager", "automation.read")).toBe(true);
    expect(can("manager", "automation.manage")).toBe(false);
    expect(can("analyst", "automation.read")).toBe(true);
    expect(can("analyst", "automation.manage")).toBe(false);
    expect(can("staff", "automation.read")).toBe(false);
    expect(can("staff", "automation.manage")).toBe(false);
  });

  it("catalogue: owner/admin/manager write, staff/analyst read only", () => {
    for (const r of ["owner", "admin", "manager"] as const) {
      expect(can(r, "catalogue.read")).toBe(true);
      expect(can(r, "catalogue.write")).toBe(true);
    }
    for (const r of ["staff", "analyst"] as const) {
      expect(can(r, "catalogue.read")).toBe(true);
      expect(can(r, "catalogue.write")).toBe(false);
    }
  });
});

describe("order permissions and state machines", () => {
  it("orders: owner/admin/manager/staff read+write, analyst read only", () => {
    for (const r of ["owner", "admin", "manager", "staff"] as const) {
      expect(can(r, "orders.read")).toBe(true);
      expect(can(r, "orders.write")).toBe(true);
    }
    expect(can("analyst", "orders.read")).toBe(true);
    expect(can("analyst", "orders.write")).toBe(false);
  });

  it("refunds are recorded only by owner/admin/manager (irreversible, so not staff or analyst)", () => {
    for (const r of ["owner", "admin", "manager"] as const) expect(can(r, "orders.refund")).toBe(true);
    for (const r of ["staff", "analyst"] as const) expect(can(r, "orders.refund")).toBe(false);
  });

  it("order transitions only move forward one step; terminal states have no exits", () => {
    expect(canTransition(orderTransitions, "placed", "confirmed")).toBe(true);
    expect(canTransition(orderTransitions, "placed", "packed")).toBe(false);
    expect(canTransition(orderTransitions, "packed", "cancelled")).toBe(true);
    expect(canTransition(orderTransitions, "shipped", "cancelled")).toBe(false);
    expect(orderTransitions.delivered).toEqual([]);
    expect(orderTransitions.cancelled).toEqual([]);
    expect(canTransition(orderTransitions, "delivered", "placed")).toBe(false);
  });

  it("payment transitions: unpaid -> paid|failed|cancelled, paid -> refunded only", () => {
    for (const from of ["pay_on_delivery", "awaiting_payment"] as const) {
      for (const to of ["paid", "failed", "cancelled"] as const) expect(canTransition(paymentTransitions, from, to)).toBe(true);
      expect(canTransition(paymentTransitions, from, "refunded")).toBe(false);
    }
    expect(canTransition(paymentTransitions, "paid", "refunded")).toBe(true);
    expect(canTransition(paymentTransitions, "paid", "failed")).toBe(false);
    for (const t of ["failed", "cancelled", "refunded"] as const) expect(paymentTransitions[t]).toEqual([]);
  });
});

describe("rate limiter", () => {
  it("allows bursts up to capacity then refills over time", () => {
    const rl = new RateLimiter(3, 1);
    const t0 = 1_000_000;
    expect([rl.take("k", t0), rl.take("k", t0), rl.take("k", t0), rl.take("k", t0)]).toEqual([true, true, true, false]);
    expect(rl.take("k", t0 + 1000)).toBe(true);
    expect(rl.take("other", t0)).toBe(true);
  });
  it("bounds memory", () => {
    const rl = new RateLimiter(1, 1, 10);
    for (let i = 0; i < 100; i++) rl.take(`k${i}`, i);
    expect((rl as unknown as { buckets: Map<string, unknown> }).buckets.size).toBeLessThanOrEqual(10);
  });
});

describe("store slug", () => {
  it("slugify yields valid non-reserved slugs for odd names", async () => {
    const { slugify, isValidSlug } = await import("@/server/modules/store-slug");
    for (const n of ["Aurora Goods", "  --  ", "அழகு கடை", "A", "www", "App", "x".repeat(200), "Café Déjà Vu!!", "ab"]) {
      const s = slugify(n);
      expect(isValidSlug(s), `${n} -> ${s}`).toBe(true);
    }
    expect(slugify("Aurora Goods")).toBe("aurora-goods");
    expect(slugify("Aurora Goods", "ab12cd")).toBe("aurora-goods-ab12cd");
  });
  it("rejects hostile or reserved slugs", async () => {
    const { isValidSlug } = await import("@/server/modules/store-slug");
    for (const s of ["", "a", "-ab", "ab-", "a--b", "UPPER", "a.b", "a_b", "a/b", "admin", "www", "x".repeat(41)]) {
      expect(isValidSlug(s), s).toBe(false);
    }
  });
});
