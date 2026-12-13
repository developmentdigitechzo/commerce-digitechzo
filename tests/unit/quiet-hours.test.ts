import { describe, expect, it } from "vitest";
import { isQuiet, isValidTimeZone, nextAllowedTime, type QuietHours } from "@/server/modules/quiet-hours";
import { quietHoursSchema } from "@/server/modules/automation-definition";
import { checkWorkerAuth, secretsMatch } from "@/server/worker/auth";
import { describeRunWaiting, describeStepOutcome } from "@/lib/automation-wording";

const night: QuietHours = { start: "21:00", end: "09:00" };
const iso = (s: string) => new Date(s);

describe("quiet hours in the store's timezone", () => {
  it("wraps midnight: evening part resumes next local morning (Asia/Kolkata, UTC+5:30)", () => {
    // 22:30 IST on 10 Mar = 17:00Z
    const at = iso("2026-03-10T17:00:00Z");
    expect(isQuiet(at, "Asia/Kolkata", night)).toBe(true);
    expect(nextAllowedTime(at, "Asia/Kolkata", night).toISOString()).toBe("2026-03-11T03:30:00.000Z"); // 09:00 IST
  });

  it("wraps midnight: after-midnight part resumes the SAME local day (day boundary)", () => {
    // 00:30 IST on 11 Mar = 19:00Z on 10 Mar (UTC date differs from the local date)
    const at = iso("2026-03-10T19:00:00Z");
    expect(nextAllowedTime(at, "Asia/Kolkata", night).toISOString()).toBe("2026-03-11T03:30:00.000Z");
  });

  it("is allowed exactly at the end instant and quiet exactly at the start instant", () => {
    expect(isQuiet(iso("2026-03-11T03:30:00Z"), "Asia/Kolkata", night)).toBe(false); // 09:00 IST
    expect(isQuiet(iso("2026-03-11T03:29:00Z"), "Asia/Kolkata", night)).toBe(true); // 08:59 IST
    expect(isQuiet(iso("2026-03-10T15:30:00Z"), "Asia/Kolkata", night)).toBe(true); // 21:00 IST
    expect(isQuiet(iso("2026-03-10T15:29:00Z"), "Asia/Kolkata", night)).toBe(false); // 20:59 IST
  });

  it("is not UTC: the same instant is quiet in one store and allowed in another", () => {
    const at = iso("2026-03-10T17:00:00Z"); // 17:00 UTC
    expect(isQuiet(at, "UTC", night)).toBe(false);
    expect(isQuiet(at, "Asia/Kolkata", night)).toBe(true);
    expect(isQuiet(at, "America/New_York", night)).toBe(false); // 13:00 EDT
  });

  it("DST start (New York, 8 Mar 2026): resume 07:00 is EDT (UTC-4), not the EST offset of the evening", () => {
    // 23:00 EST on 7 Mar = 04:00Z on 8 Mar. The clocks jump at 02:00 local.
    const at = iso("2026-03-08T04:00:00Z");
    const q: QuietHours = { start: "22:00", end: "07:00" };
    expect(isQuiet(at, "America/New_York", q)).toBe(true);
    expect(nextAllowedTime(at, "America/New_York", q).toISOString()).toBe("2026-03-08T11:00:00.000Z"); // 07:00 EDT
  });

  it("DST end (New York, 1 Nov 2026): resume 07:00 is EST (UTC-5)", () => {
    const at = iso("2026-11-01T05:30:00Z"); // 01:30 EDT
    const q: QuietHours = { start: "22:00", end: "07:00" };
    expect(isQuiet(at, "America/New_York", q)).toBe(true);
    expect(nextAllowedTime(at, "America/New_York", q).toISOString()).toBe("2026-11-01T12:00:00.000Z"); // 07:00 EST
  });

  it("a window that ends inside a DST gap never returns a still-quiet instant", () => {
    // Gap 02:00-03:00 on 8 Mar; a window ending 02:30 local
    const q: QuietHours = { start: "23:00", end: "02:30" };
    const at = iso("2026-03-08T04:30:00Z"); // 23:30 EST on 7 Mar
    const next = nextAllowedTime(at, "America/New_York", q);
    expect(next.getTime()).toBeGreaterThan(at.getTime());
    expect(isQuiet(next, "America/New_York", q)).toBe(false);
  });

  it("supports a same-day window (no wrap)", () => {
    const q: QuietHours = { start: "12:00", end: "14:00" };
    const at = iso("2026-03-10T07:00:00Z"); // 12:30 IST
    expect(isQuiet(at, "Asia/Kolkata", q)).toBe(true);
    expect(nextAllowedTime(at, "Asia/Kolkata", q).toISOString()).toBe("2026-03-10T08:30:00.000Z");
  });

  it("returns the same instant when sending is allowed", () => {
    const at = iso("2026-03-10T10:00:00Z");
    expect(nextAllowedTime(at, "Asia/Kolkata", night)).toBe(at);
  });

  it("validates timezones and the rule shape", () => {
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone(null)).toBe(false);
    expect(quietHoursSchema.safeParse({ start: "21:00", end: "09:00" }).success).toBe(true);
    expect(quietHoursSchema.safeParse({ start: "21:00", end: "21:00" }).success).toBe(false);
    expect(quietHoursSchema.safeParse({ start: "25:00", end: "09:00" }).success).toBe(false);
    expect(quietHoursSchema.safeParse({ start: "9:00", end: "10:00" }).success).toBe(false);
  });
});

describe("worker secret check", () => {
  const secret = "s3cret-s3cret-s3cret-1234";
  it("refuses everything when the secret is unset or too short", () => {
    expect(checkWorkerAuth(`Bearer ${secret}`, undefined)).toBe("not_configured");
    expect(checkWorkerAuth(`Bearer ${secret}`, "")).toBe("not_configured");
    expect(checkWorkerAuth("Bearer short", "short")).toBe("not_configured");
  });
  it("accepts only the exact bearer secret", () => {
    expect(checkWorkerAuth(`Bearer ${secret}`, secret)).toBe("ok");
    expect(checkWorkerAuth(`bearer ${secret}`, secret)).toBe("ok");
    expect(checkWorkerAuth(null, secret)).toBe("unauthorized");
    expect(checkWorkerAuth(secret, secret)).toBe("unauthorized"); // no scheme
    expect(checkWorkerAuth(`Bearer ${secret}x`, secret)).toBe("unauthorized");
    expect(checkWorkerAuth(`Bearer ${secret.slice(0, -1)}`, secret)).toBe("unauthorized");
    expect(checkWorkerAuth(`Basic ${secret}`, secret)).toBe("unauthorized");
  });
  it("compares without throwing on different lengths (hash-then-timingSafeEqual)", () => {
    expect(secretsMatch("a", "a-much-longer-value")).toBe(false);
    expect(secretsMatch("", "x")).toBe(false);
    expect(secretsMatch("same-value-1234567", "same-value-1234567")).toBe(true);
  });
});

describe("run wording is honest", () => {
  it("never says delivered", () => {
    const all = [
      describeStepOutcome("sent", "outbox_1"),
      describeStepOutcome("sent", "fake_1"),
      describeStepOutcome("deferred_quiet_hours"),
      describeStepOutcome("blocked_no_timezone"),
      describeRunWaiting("queued", "quiet_hours", new Date("2026-03-11T03:30:00Z")) ?? "",
    ].join(" ");
    // "delivered" may only appear negated.
    expect(all.toLowerCase().replaceAll("not delivered to anyone", "")).not.toContain("delivered");
    expect(describeStepOutcome("sent", "outbox_9")).toBe("Sent to test outbox (not delivered to anyone)");
    expect(describeRunWaiting("completed", null, null)).toBeNull();
    expect(describeRunWaiting("queued", "quiet_hours", null)).toContain("Not sent yet");
  });
});
