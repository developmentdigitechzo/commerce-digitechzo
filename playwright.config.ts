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
    // STORE_ROOT_DOMAIN turns on <slug>.localhost:<port> host routing for the storefront e2e.
    command: `rm -rf .data/e2e && PGLITE_DIR=.data/e2e ALLOW_EMBEDDED_DB=true APP_URL=http://localhost:${PORT} STORE_ROOT_DOMAIN=localhost:${PORT} npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
