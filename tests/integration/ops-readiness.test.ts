import { describe, expect, it } from "vitest";
import { freshDb } from "../helpers";
import { checkReadiness, expectedMigrationCount } from "@/server/readiness";

describe("readiness against a real (PGlite) migrated database", () => {
  it("is ready when every shipped migration is applied", async () => {
    const db = await freshDb();
    const expected = expectedMigrationCount();
    expect(expected).toBeGreaterThan(10);
    const r = await checkReadiness(db);
    expect(r.ready).toBe(true);
    expect(r.migrations).toEqual({ applied: expected, expected });
  });
  it("is not ready when the code expects more migrations than were applied", async () => {
    const db = await freshDb();
    const r = await checkReadiness(db, { expectedMigrations: (expectedMigrationCount() ?? 0) + 1 });
    expect(r.ready).toBe(false);
    expect(r.checks.migrations).toBe("behind");
  });
});
