import { defineConfig, devices } from "@playwright/test";

// `pnpm test:e2e` sets these through scripts/with-test-services.mjs: a run has its own servers, services and ports.
const { BASE_URL, WEBAPP_URL } = process.env;
if (!BASE_URL || !WEBAPP_URL) throw new Error("Run the browser suite with `pnpm test:e2e`, from the repo root.");

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEBAPP_URL,
    trace: "retain-on-failure",
    // No test may reach the real Google, not even through a redirect that `page.route` does not see.
    launchOptions: { args: ["--host-resolver-rules=MAP accounts.google.com ~NOTFOUND"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "pnpm --filter @buzzy-finance/api start:e2e",
      url: `${BASE_URL}/api/v1/status`,
      timeout: 180_000,
    },
    {
      // A production build: Next allows one `next dev` per folder, and `pnpm dev` may hold it.
      command: "pnpm --filter @buzzy-finance/web start:e2e",
      url: WEBAPP_URL,
      env: { PORT: new URL(WEBAPP_URL).port, HOSTNAME: "127.0.0.1", SERVICE_URL: BASE_URL },
      timeout: 180_000,
    },
  ],
});
