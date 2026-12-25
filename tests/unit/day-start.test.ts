import { describe, expect, it } from "vitest";
import { startOfDayInZone } from "@/server/modules/store-insights";

const start = (iso: string, zone: string) => startOfDayInZone(new Date(iso), zone).toISOString();

describe("startOfDayInZone", () => {
  it("handles ordinary, half-hour and far zones", () => {
    expect(start("2026-06-10T20:00:00Z", "Asia/Kolkata")).toBe("2026-06-10T18:30:00.000Z");
    expect(start("2026-06-10T05:00:00Z", "UTC")).toBe("2026-06-10T00:00:00.000Z");
    expect(start("2026-06-10T11:00:00Z", "Pacific/Kiritimati")).toBe("2026-06-10T10:00:00.000Z");
    expect(start("2026-06-10T05:00:00Z", "Not/AZone")).toBe("2026-06-10T00:00:00.000Z");
  });
  it("starts the day at 01:00 where daylight saving skips midnight", () => {
    // Cairo 2024-04-26: 00:00 does not exist, the day starts at 01:00 (+03:00).
    expect(start("2024-04-26T12:00:00Z", "Africa/Cairo")).toBe("2024-04-25T22:00:00.000Z");
  });
  it("is exact on 23 and 25 hour days", () => {
    expect(start("2026-03-29T21:00:00Z", "Europe/London")).toBe("2026-03-29T00:00:00.000Z");
    expect(start("2026-10-25T23:30:00Z", "Europe/London")).toBe("2026-10-24T23:00:00.000Z");
  });
  it("returns the boundary itself", () => {
    expect(start("2026-06-10T18:30:00.500Z", "Asia/Kolkata")).toBe("2026-06-10T18:30:00.000Z");
  });
});
