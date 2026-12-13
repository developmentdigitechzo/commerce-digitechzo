import { describe, expect, it } from "vitest";
import { safeErrorSummary, sanitizeLogValue } from "@/server/logging";

function queryError() {
  const e = new Error('Failed query: insert into "store_customers" ("email","phone") values ($1,$2)\nparams: victim.buyer@example.test,+919876543210');
  e.name = "DrizzleQueryError";
  (e as unknown as { cause: unknown }).cause = { code: "23505", constraint_name: "store_customers_email_key" };
  return e;
}

describe("logging never carries bound SQL values", () => {
  it("a database error is logged as name, SQLSTATE and constraint only", () => {
    const out = JSON.stringify(sanitizeLogValue({ error: queryError() }));
    expect(out).not.toContain("victim.buyer");
    expect(out).not.toContain("919876543210");
    expect(out).not.toContain("params");
    expect(out).toContain("23505");
    expect(out).toContain("store_customers_email_key");
  });

  it("safeErrorSummary has no values for query errors and keeps ordinary messages short", () => {
    expect(safeErrorSummary(queryError())).not.toContain("victim");
    expect(safeErrorSummary(new Error("boom"))).toBe("Error: boom");
    expect(safeErrorSummary("x")).toBe("unknown");
    expect(safeErrorSummary(new Error("x".repeat(1000))).length).toBeLessThan(340);
  });
});
