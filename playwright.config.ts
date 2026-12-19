import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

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
    // The first platform admin is created with the real CLI (random password, written to .data/e2e-platform-admin.txt, git-ignored).
    // STORE_ROOT_DOMAIN turns on <slug>.localhost:<port> host routing for the storefront e2e.
    command: `rm -rf .data/e2e && mkdir -p .data && PGLITE_DIR=.data/e2e PLATFORM_ADMIN_EMAIL=e2e-staff@example.test npx tsx scripts/create-platform-admin.ts > .data/e2e-platform-admin.txt && PGLITE_DIR=.data/e2e PLATFORM_ADMIN_ENABLED=true PLATFORM_ADMIN_ALLOW_NO_2FA=true EMAIL_PROVIDER=fake ALLOW_FAKE_EMAIL=true ALLOW_DEV_MAIL_INBOX=true ALLOW_EMBEDDED_DB=true APP_URL=http://localhost:${PORT} STORE_ROOT_DOMAIN=localhost:${PORT} npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
