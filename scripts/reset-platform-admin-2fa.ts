/**
 * Resets two-step sign-in for ONE platform admin (lost phone and lost recovery codes). Run by the platform owner on
 * the server; there is deliberately no web page or API that can turn two-step off.
 *
 *   PLATFORM_ADMIN_EMAIL=staff@yourcompany.com DATABASE_URL=postgres://... npx tsx scripts/reset-platform-admin-2fa.ts
 *
 * Effect: the admin's authenticator secret and recovery codes are deleted, every session and open sign-in step of
 * theirs ends at once, and they must set up two-step again at their next sign-in (password still required).
 * Writes a `platform.2fa.reset` audit row. Check who is asking before you run it.
 */
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createDb, type Db } from "../src/server/db/factory";
import { resetPlatformAdminTwoStep } from "../src/server/modules/platform-2fa";

export async function resetAdminTwoStep(db: Db, env: Record<string, string | undefined>, print: (line: string) => void): Promise<void> {
  const email = (env.PLATFORM_ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!email) throw new Error("Set PLATFORM_ADMIN_EMAIL to the staff member's email address.");
  try {
    const r = await resetPlatformAdminTwoStep(db, email);
    print(`Two-step sign-in was reset for ${email}.`);
    print(`Sessions ended: ${r.sessionsEnded}. They must set up two-step again at their next sign-in.`);
  } catch (e) {
    if ((e as { code?: string }).code === "not_found") throw new Error(`No platform admin has the email ${email}. Nothing was changed.`);
    throw e;
  }
}

async function main() {
  const db = await createDb(
    process.env.DATABASE_URL
      ? { databaseUrl: process.env.DATABASE_URL, migrationUrl: process.env.DATABASE_URL_UNPOOLED || undefined }
      : { pgliteDir: process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pglite") },
  );
  try {
    await resetAdminTwoStep(db, process.env, (l) => console.log(l));
  } finally {
    const client = (db as unknown as { $client?: { close?: () => Promise<void>; end?: () => Promise<void> } }).$client;
    await (client?.close?.() ?? client?.end?.());
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(e instanceof Error ? e.message : "Failed.");
      process.exit(1);
    });
}
