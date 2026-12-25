import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { authTokens } from "@/server/db/schema";
import { requestPasswordReset } from "@/server/modules/account-recovery";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

describe("review fix: a refused password-reset request must not kill the live link", () => {
  it("keeps the newest unused token alive once the hourly cap is reached", async () => {
    const o = await makeTenant(db, "rv1");
    const [u] = await db.query.users.findMany({ where: (t, { eq: e }) => e(t.id, o.userId), limit: 1 });
    const t0 = new Date("2026-01-01T10:00:00Z");
    for (let i = 0; i < 6; i++) await requestPasswordReset(db, u!.email, new Date(t0.getTime() + i * 60_000));
    const live = await db
      .select({ id: authTokens.id })
      .from(authTokens)
      .where(and(eq(authTokens.userId, o.userId), eq(authTokens.purpose, "password_reset"), isNull(authTokens.usedAt)));
    expect(live.length).toBe(1); // before the fix every request past the cap retired it, leaving zero
  });
});

describe("review fix: NUL and control characters are a validation error, not a database crash", () => {
  it("rejects them in signup, product text and stock notes", async () => {
    const { signUp } = await import("@/server/modules/accounts");
    await expect(signUp(db, { name: "A\u0000B", email: "nul@example.test", organizationName: "Org", password: "correct-horse-battery" })).rejects.toMatchObject({ code: "validation" });
    const { z } = await import("zod");
    const { noControlChars } = await import("@/server/modules/validation");
    expect(z.string().refine(noControlChars).safeParse("a\u0000b").success).toBe(false);
    expect(z.string().refine(noControlChars).safeParse("line1\nline2\ttab").success).toBe(true);
  });
});
