/**
 * Post-deploy smoke test against a real environment (spec §15, CI step 5).
 *   STAGING_URL=https://staging.example.com npx playwright test -c playwright.staging.config.ts
 * Read-only: it signs nobody up and changes no data.
 */
import { expect, test } from "@playwright/test";

test("the app loads under its CSP and reaches the API", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));

  const response = await page.goto("/login");
  expect(response?.status()).toBe(200);
  const csp = response?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");

  await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
  // Refresh without a session answers 401/403 from the API, through the same origin.
  const refresh = await page.request.post("/api/v1/auth/refresh");
  expect([401, 403]).toContain(refresh.status());
  const health = await page.request.get("/health/ready");
  expect(health.status()).toBe(200);

  expect(problems.filter((p) => !/401|403/.test(p))).toEqual([]);
});

test("client-side routes are served by the SPA", async ({ page }) => {
  const response = await page.goto("/d/00000000-0000-0000-0000-000000000000");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/login/);
});
