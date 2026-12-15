import { defineConfig, devices } from "@playwright/test";

/** Smoke tests against a deployed environment; see e2e-staging/smoke.spec.ts. */
export default defineConfig({
  testDir: "e2e-staging",
  timeout: 30_000,
  retries: 2,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: process.env.STAGING_URL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
