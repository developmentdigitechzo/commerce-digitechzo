import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { stockAudits } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { freshDb, makeTenant } from "../helpers";

it("migration 0032 upgrades a database that already holds two open audits in one store", async () => {
  const db = await freshDb();
  const ctx = await makeTenant(db);
  const store = await createNativeStore(db, ctx, { name: "Upgrade", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
  await db.execute(sql`drop index stock_audits_one_open_key`);
  const row = (title: string, status: "draft" | "counting" | "applied", day: number) => ({ tenantId: ctx.tenantId, storeId: store.id, title, status, createdByUserId: ctx.userId, createdAt: new Date(Date.UTC(2026, 0, day)) });
  await db.insert(stockAudits).values([row("newer draft", "draft", 3), row("older count", "counting", 1), row("newer count", "counting", 2), row("done", "applied", 1)]);

  for (const statement of readFileSync("drizzle/0032_one_open_stock_audit.sql", "utf8").split("--> statement-breakpoint")) await db.execute(sql.raw(statement));

  const after = Object.fromEntries((await db.select().from(stockAudits)).map((a) => [a.title, a.status]));
  expect(after).toEqual({ "newer draft": "cancelled", "older count": "cancelled", "newer count": "counting", done: "applied" });
});
