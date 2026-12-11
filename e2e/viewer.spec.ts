import { expect, test, type Page } from "@playwright/test";

import { DOC_ID, mockBackend } from "./mockApi";

const FIRST_PAGE_BUDGET_MS = 2000; // spec Phase 3 acceptance

async function timeToFirstPage(page: Page): Promise<number> {
  return page
    .waitForFunction(
      () => performance.getEntriesByName("viewer:time-to-first-page")[0]?.duration ?? false,
      undefined,
      { timeout: 15_000 },
    )
    .then((h) => h.jsonValue());
}

test("500-page PDF shows its first page in under 2 s, before the whole file arrives", async ({
  page,
}) => {
  const stats = await mockBackend(page, 500);
  await page.goto(`/d/${DOC_ID}`);
  const ms = await timeToFirstPage(page);
  const bytesAtFirstPage = stats.bytesServed;
  console.log(
    `time to first page: ${Math.round(ms)} ms; ${bytesAtFirstPage} of ${stats.fileSize} B loaded then (${stats.rangeRequests} range requests so far)`,
  );
  expect(ms).toBeLessThan(FIRST_PAGE_BUDGET_MS);
  await expect(page.getByRole("region", { name: "Page 1 of 500" })).toBeVisible();
  // Range loading: page 1 did not wait for the whole document.
  expect(bytesAtFirstPage).toBeLessThan(stats.fileSize);
  await expect(page.getByLabel("Page number")).toHaveValue("1");
  await expect(page.getByText("/ 500")).toBeVisible();
});

test("virtualizes pages and navigates", async ({ page }) => {
  await mockBackend(page, 500);
  await page.goto(`/d/${DOC_ID}`);
  await timeToFirstPage(page);
  // Only the viewport ± 2 pages are in the DOM.
  expect(await page.locator(".pdf-page").count()).toBeLessThanOrEqual(8);

  await page.getByLabel("Page number").fill("250");
  await page.getByLabel("Page number").press("Enter");
  const p250 = page.getByRole("region", { name: "Page 250 of 500" });
  await expect(p250).toBeVisible();
  await expect(p250.locator("canvas")).not.toHaveClass(/opacity-0/, { timeout: 10_000 });
  await expect(page.getByLabel("Page number")).toHaveValue("250");
  expect(await page.locator(".pdf-page").count()).toBeLessThanOrEqual(8);

  // Smooth scroll: frames keep coming while scrolling through many pages.
  const longFrames = await page.evaluate(async () => {
    const el = document.querySelector<HTMLElement>('[aria-label="Document pages"]');
    if (!el) return -1;
    let last = performance.now();
    let long = 0;
    for (let i = 0; i < 60; i++) {
      el.scrollTop += 400;
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      if (now - last > 100) long += 1;
      last = now;
    }
    return long;
  });
  console.log(`frames over 100 ms during scroll: ${longFrames}/60`);
  expect(longFrames).toBeLessThanOrEqual(6);
});

test("selectable text layer and in-document search", async ({ page }) => {
  await mockBackend(page, 40);
  await page.goto(`/d/${DOC_ID}`);
  await timeToFirstPage(page);
  const first = page.getByRole("region", { name: "Page 1 of 40" });
  await expect(first.locator(".textLayer").getByText("Page 1", { exact: true })).toHaveCount(1);

  await page.keyboard.press("Control+f");
  const find = page.getByLabel("Find in document");
  await expect(find).toBeFocused();
  await find.fill("Section 23:");
  await expect(page.getByRole("status").filter({ hasText: "1 of 1" })).toBeVisible({
    timeout: 15_000,
  });
  const hitPage = page.getByRole("region", { name: "Page 23 of 40" });
  await expect(hitPage).toBeVisible();
  await expect(hitPage.locator("svg rect")).toHaveCount(1);
  await expect(page.getByLabel("Page number")).toHaveValue("23");
});

test("zoom keeps the reading position and rotated pages render", async ({ page }) => {
  await mockBackend(page, 120);
  await page.goto(`/d/${DOC_ID}`);
  await timeToFirstPage(page);
  await page.getByLabel("Page number").fill("97");
  await page.getByLabel("Page number").press("Enter");
  const rotated = page.getByRole("region", { name: "Page 97 of 120" });
  await expect(rotated).toBeVisible();
  const box = await rotated.boundingBox();
  expect(box && box.width > box.height).toBe(true); // /Rotate 90 → landscape

  await page.keyboard.press("Control+=");
  await page.keyboard.press("Control+=");
  await expect(page.getByLabel("Page number")).toHaveValue("97");
});
