import { describe, expect, it } from "vitest";
import {
  addDays,
  dailyOrderCounts,
  dayWindow,
  localDayKey,
  parseRange,
  safeTimeZone,
  totalsByCurrency,
  zonedDayStartUtc,
  type Bucket,
} from "@/lib/dashboard-range";
import { formatDayKey } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { actions, can } from "@/server/tenancy/permissions";
import { limitState } from "@/server/modules/usage-limits";

describe("dashboard day rule (store time zone)", () => {
  it("uses the store's local calendar day, not UTC", () => {
    // Kolkata is UTC+5:30, so 19:00 UTC on the 10th is already 00:30 on the 11th there.
    const t = new Date("2026-03-10T19:00:00Z");
    expect(localDayKey(t, "UTC")).toBe("2026-03-10");
    expect(localDayKey(t, "Asia/Kolkata")).toBe("2026-03-11");
    expect(localDayKey(t, "America/Los_Angeles")).toBe("2026-03-10");
  });

  it("local midnight is an exact instant, and one millisecond earlier is the previous day", () => {
    const start = zonedDayStartUtc("2026-03-11", "Asia/Kolkata");
    expect(start.toISOString()).toBe("2026-03-10T18:30:00.000Z");
    expect(localDayKey(start, "Asia/Kolkata")).toBe("2026-03-11");
    expect(localDayKey(new Date(start.getTime() - 1), "Asia/Kolkata")).toBe("2026-03-10");
  });

  it("handles DST days: 23 and 25 hour days still start at local midnight", () => {
    const spring = zonedDayStartUtc("2026-03-08", "America/New_York"); // EST (UTC-5)
    const springNext = zonedDayStartUtc("2026-03-09", "America/New_York"); // EDT (UTC-4)
    expect(spring.toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(springNext.toISOString()).toBe("2026-03-09T04:00:00.000Z");
    expect((springNext.getTime() - spring.getTime()) / 3_600_000).toBe(23);
    const fallStart = zonedDayStartUtc("2026-11-01", "America/New_York");
    const fallNext = zonedDayStartUtc("2026-11-02", "America/New_York");
    expect((fallNext.getTime() - fallStart.getTime()) / 3_600_000).toBe(25);
  });

  it("builds an oldest-to-newest window ending today, with an exclusive end at tomorrow's midnight", () => {
    const now = new Date("2026-03-10T19:00:00Z");
    const w = dayWindow(now, "Asia/Kolkata", 7);
    expect(w.today).toBe("2026-03-11");
    expect(w.days).toHaveLength(7);
    expect(w.days[0]).toBe("2026-03-05");
    expect(w.days[6]).toBe("2026-03-11");
    expect(w.startUtc.toISOString()).toBe("2026-03-04T18:30:00.000Z");
    expect(w.endUtc.toISOString()).toBe("2026-03-11T18:30:00.000Z");
  });

  it("crosses month and year ends", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(dayWindow(new Date("2027-01-02T10:00:00Z"), "UTC", 3).days).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("falls back to UTC for a missing or invalid zone", () => {
    expect(safeTimeZone(null)).toBe("UTC");
    expect(safeTimeZone("Not/AZone")).toBe("UTC");
    expect(safeTimeZone("Asia/Kolkata")).toBe("Asia/Kolkata");
  });

  it("accepts only 7, 30 and 90 day ranges", () => {
    expect(parseRange("30")).toBe(30);
    expect(parseRange(["90"])).toBe(90);
    expect(parseRange("1000")).toBe(7);
    expect(parseRange("abc")).toBe(7);
    expect(parseRange(undefined)).toBe(7);
  });
});

describe("bucketing and currency separation", () => {
  const b = (day: string, currency: string, orders: number, valueMinor: number, paidMinor = 0): Bucket => ({ day, currency, orders, valueMinor, paidMinor });
  const buckets = [b("2026-03-10", "INR", 2, 20000, 10000), b("2026-03-10", "USD", 1, 500), b("2026-03-09", "INR", 1, 5000, 5000), b("2026-02-01", "INR", 9, 99999)];

  it("never adds currencies together and rounds the average to whole minor units", () => {
    const t = totalsByCurrency(buckets, "2026-03-09", "2026-03-10");
    expect(t).toEqual([
      { currency: "INR", orders: 3, valueMinor: 25000, paidMinor: 15000, averageOrderMinor: 8333 },
      { currency: "USD", orders: 1, valueMinor: 500, paidMinor: 0, averageOrderMinor: 500 },
    ]);
  });

  it("ignores days outside the range and returns nothing for an empty period", () => {
    expect(totalsByCurrency(buckets, "2026-03-11", "2026-03-12")).toEqual([]);
  });

  it("zero-fills only real days: a quiet day is a real zero, order counts match the buckets", () => {
    const days = ["2026-03-08", "2026-03-09", "2026-03-10"];
    expect(dailyOrderCounts(buckets, days)).toEqual([
      { day: "2026-03-08", orders: 0 },
      { day: "2026-03-09", orders: 1 },
      { day: "2026-03-10", orders: 3 },
    ]);
  });
});

describe("formatting", () => {
  it("formats day keys and minor units", () => {
    expect(formatDayKey("2026-03-05")).toBe("05 Mar");
    expect(formatMinor(149900, "INR")).toContain("1,499.00");
    expect(formatMinor(5, "USD")).toContain("0.05");
  });
});

describe("limit states", () => {
  it("no limit configured is 'no_limit' (never an invented cap)", () => {
    expect(limitState(5000, null, 80)).toEqual({ state: "no_limit", usedPct: null });
  });
  it("warns at the configured percentage and at the limit, otherwise ok", () => {
    expect(limitState(79, 100, 80).state).toBe("ok");
    expect(limitState(80, 100, 80).state).toBe("warning");
    expect(limitState(100, 100, 80).state).toBe("reached");
    expect(limitState(150, 100, null).state).toBe("reached");
    expect(limitState(99, 100, null).state).toBe("ok");
  });
  it("an unmeasured value never claims a state", () => {
    expect(limitState(null, 100, 80).state).toBe("ok");
  });
});

describe("permission matrix: analytics", () => {
  it("full analytics for owner/admin/manager/analyst; staff only operational", () => {
    expect(actions).toContain("analytics.read");
    for (const r of ["owner", "admin", "manager", "analyst"] as const) {
      expect(can(r, "analytics.read")).toBe(true);
      expect(can(r, "analytics.operational")).toBe(true);
    }
    expect(can("staff", "analytics.read")).toBe(false);
    expect(can("staff", "analytics.operational")).toBe(true);
  });
  it("usage screen is readable by owner/admin/manager/analyst, not staff", () => {
    for (const r of ["owner", "admin", "manager", "analyst"] as const) expect(can(r, "usage.read")).toBe(true);
    expect(can("staff", "usage.read")).toBe(false);
  });
});
