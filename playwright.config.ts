import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
// Fresh random key per run that encrypts staff two-step secrets (production start requires one when the portal is on).
const TOTP_KEY = process.env.E2E_PLATFORM_TOTP_KEY ?? randomBytes(32).toString("base64");
process.env.E2E_PLATFORM_TOTP_KEY = TOTP_KEY; // keep the same key if this file is evaluated again in a worker
const createAdmin = (who: string) =>
  `PGLITE_DIR=.data/e2e PLATFORM_ADMIN_EMAIL=e2e-staff-${who}@example.test npx tsx scripts/create-platform-admin.ts > .data/e2e-platform-admin-${who}.txt`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "mobile", use: { ...devices["Pixel 5"] } },
  ],
  webServer: {
    // Fresh embedded database per run; requires `npm run build` first (test:e2e does it).
    // Production start validates config (src/server/config.ts): embedded DB must be allowed explicitly.
    // One platform admin per project is created with the real CLI (random password, written to
    // .data/e2e-platform-admin-<project>.txt, git-ignored). Each enrols two-step sign-in through the real UI in the test.
    // STORE_ROOT_DOMAIN turns on <slug>.localhost:<port> host routing for the storefront e2e.
    command: `rm -rf .data/e2e && mkdir -p .data && ${createAdmin("desktop")} && ${createAdmin("mobile")} && PGLITE_DIR=.data/e2e PLATFORM_ADMIN_ENABLED=true PLATFORM_TOTP_KEY='${TOTP_KEY}' EMAIL_PROVIDER=fake ALLOW_FAKE_EMAIL=true ALLOW_DEV_MAIL_INBOX=true ALLOW_EMBEDDED_DB=true APP_URL=http://localhost:${PORT} STORE_ROOT_DOMAIN=localhost:${PORT} npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
