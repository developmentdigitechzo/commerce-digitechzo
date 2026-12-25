import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";
import { resolveReportRange } from "@/lib/report-range";
import { describeAudit, safeDetail } from "@/lib/audit-summary";

describe("csv", () => {
  it("prefixes formula starts with a quote, escapes quotes, commas and newlines", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\t=1")).toBe("\"'\t=1\"".replace('"', "").replace(/"$/, ""));
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("fine")).toBe("fine");
    expect(csvCell(null)).toBe("");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(Number.NaN)).toBe("");
  });
  it("writes CRLF rows and a byte order mark", () => {
    expect(toCsv(["a", "b"], [[1, "=x"]])).toBe("\uFEFFa,b\r\n1,'=x\r\n");
  });
});

describe("report range", () => {
  const now = new Date("2026-06-15T20:00:00Z"); // 01:30 on 16 June in Kolkata
  it("uses the store's calendar day", () => {
    const r = resolveReportRange({ range: "7" }, now, "Asia/Kolkata");
    expect(r).toMatchObject({ ok: true, range: { fromDay: "2026-06-10", toDay: "2026-06-16", days: 7 } });
    const u = resolveReportRange({ range: "7" }, now, "UTC");
    expect(u).toMatchObject({ ok: true, range: { toDay: "2026-06-15" } });
  });
  it("defaults to 30 days and falls back to UTC for a bad zone", () => {
    expect(resolveReportRange({}, now, "Nowhere/Zone")).toMatchObject({ ok: true, range: { days: 30, timeZone: "UTC" } });
  });
  it("bounds custom ranges to 366 days", () => {
    expect(resolveReportRange({ range: "custom", from: "2025-06-15", to: "2026-06-15" }, now, "UTC")).toMatchObject({ ok: true, range: { days: 366 } });
    expect(resolveReportRange({ range: "custom", from: "2025-06-14", to: "2026-06-15" }, now, "UTC").ok).toBe(false);
    expect(resolveReportRange({ range: "custom", from: "2026-06-16", to: "2026-06-16" }, now, "UTC").ok).toBe(false);
    expect(resolveReportRange({ range: "custom", from: "1999-01-01", to: "1999-01-02" }, now, "UTC").ok).toBe(false);
  });
});

describe("audit summary allow-list", () => {
  it("drops every key that is not allow-listed (secrets, hints, ids, free text)", () => {
    const d = safeDetail({
      orderNumber: 7,
      keyPrefix: "dtz_live_abc",
      keyHint: "9f3c",
      token: "secret",
      idempotencyKey: "k",
      conversationId: "c",
      emailDomain: "example.com",
      note: "call me",
      nested: { orderNumber: 1 },
      list: [1],
      code: "SAVE10",
    });
    expect(d).toEqual({ orderNumber: 7, code: "SAVE10" });
  });
  it("describes known actions in plain words and shows unknown ones by raw name only", () => {
    expect(describeAudit("order.status_changed", { orderNumber: 12, from: "placed", to: "confirmed" }).text).toBe("Order #12 moved from Placed to Confirmed.");
    expect(describeAudit("order.placed", { orderNumber: 3, totalMinor: 150000, currency: "INR" }).text).toContain("Order #3 was placed for");
    const unknown = describeAudit("weird.new_thing", { secret: "x", orderNumber: 1 });
    expect(unknown).toEqual({ text: "weird.new_thing", known: false });
  });
  it("shows sensitive rows without any stored detail", () => {
    const l = describeAudit("integration.credentials_saved", { keyHint: "1234", provider: "woocommerce" }, { isSensitive: true });
    expect(l.text).toBe("Connection credentials were saved.");
    expect(JSON.stringify(l)).not.toContain("1234");
    expect(describeAudit("domain.added", { hostname: "shop.example.com", secret: "no" }, { isSensitive: true }).text).not.toContain("shop.example.com");
  });
  it("a hostile summary string is shortened and stripped of control characters", () => {
    const d = safeDetail({ slug: `a\u0000b\n${"x".repeat(500)}` });
    expect(String(d.slug).length).toBe(80);
    expect(/[\u0000-\u001f]/.test(String(d.slug))).toBe(false);
  });
});
