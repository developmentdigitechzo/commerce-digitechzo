/**
 * Creates the FIRST platform super-admin (DigiTechzo staff). The only way to create one: there is no sign-up page,
 * no default account and no password in any environment file.
 *
 *   PLATFORM_ADMIN_EMAIL=you@yourcompany.com DATABASE_URL=postgres://... npx tsx scripts/create-platform-admin.ts
 *
 * A random password is generated, printed ONCE to this terminal and stored only as a scrypt hash. Copy it into a
 * password manager immediately; it cannot be shown again. Refuses to run if the email already exists.
 * Never log, commit or paste the output anywhere else.
 */
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createDb, type Db } from "../src/server/db/factory";
import { createPlatformAdmin } from "../src/server/modules/platform-auth";

export async function createFirstPlatformAdmin(
  db: Db,
  env: Record<string, string | undefined>,
  print: (line: string) => void,
): Promise<{ email: string; password: string }> {
  const email = (env.PLATFORM_ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!email) throw new Error("Set PLATFORM_ADMIN_EMAIL to the staff member's email address.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error("PLATFORM_ADMIN_EMAIL is not a valid email address.");
  // Never read a password from the environment: it is always generated here.
  const password = randomBytes(18).toString("base64url");
  try {
    await createPlatformAdmin(db, { email, name: (env.PLATFORM_ADMIN_NAME ?? "").trim() || "Platform owner", password, role: "platform_owner" });
  } catch (e) {
    if ((e as { code?: string }).code === "conflict") throw new Error(`A platform admin with the email ${email} already exists. Nothing was changed.`);
    const fields = (e as { fieldErrors?: Record<string, string> }).fieldErrors;
    if (fields && Object.keys(fields).length > 0) {
      throw new Error(`Invalid input: ${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("; ")}`);
    }
    throw e;
  }
  print("Platform admin created.");
  print(`email:    ${email}`);
  print(`password: ${password}`);
  print("This password is shown ONCE and only its hash is stored. Save it in a password manager now.");
  print("Turn the portal on with PLATFORM_ADMIN_ENABLED=true, then sign in at /platform/login.");
  print("At the first sign-in you must set up two-step sign-in with an authenticator app; do it straight away.");
  return { email, password };
}

async function main() {
  const db = await createDb(
    process.env.DATABASE_URL
      ? { databaseUrl: process.env.DATABASE_URL, migrationUrl: process.env.DATABASE_URL_UNPOOLED || undefined }
      : { pgliteDir: process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pglite") },
  );
  try {
    await createFirstPlatformAdmin(db, process.env, (l) => console.log(l));
  } finally {
    // Flush and release the database (embedded PGlite writes to disk on close; postgres-js ends its pool).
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
