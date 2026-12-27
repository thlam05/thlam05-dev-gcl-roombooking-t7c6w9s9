import { defineConfig, devices } from "@playwright/test";

// E2E tests. They need the API (:5000, with PASSWORD_SEED set so the demo accounts exist) and
// the web dev server (:5173). Playwright starts both through the root `npm run dev` unless
// they are already running.
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev --prefix ../..",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
