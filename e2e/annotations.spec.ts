/**
 * Phase 4 acceptance: annotations persist at correct positions across zoom and rotated pages.
 * Plus text markup from a selection, undo/redo, comments with @mentions, and read-only roles.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

import { BO, mockAnnotations } from "./mockAnnotations";
import { DOC_ID, mockBackend } from "./mockApi";

async function open(page: Page, pageNumber: number, total: number): Promise<Locator> {
  await page.goto(`/d/${DOC_ID}`);
  const field = page.getByLabel("Page number");
  await expect(field).toHaveValue("1", { timeout: 15_000 });
  if (pageNumber !== 1) {
    await field.fill(String(pageNumber));
    await field.press("Enter");
  }
  const region = page.getByRole("region", {
    name: `Page ${String(pageNumber)} of ${String(total)}`,
  });
  await expect(region.locator("canvas")).not.toHaveClass(/opacity-0/, { timeout: 15_000 });
  return region;
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error("not visible");
  return b;
}

/** The drawn rect's offset inside its page, in CSS px. */
async function offsetInPage(page: Locator) {
  const p = await box(page);
  const r = await box(page.locator('[data-annotation-type="rectangle"] rect').first());
  return { left: r.x - p.x, top: r.y - p.y, width: r.width, height: r.height, page: p };
}

test("a shape on a rotated page keeps its position across zoom and reload", async ({ page }) => {
  await mockBackend(page, 120);
  const log = await mockAnnotations(page);
  let region = await open(page, 97, 120); // /Rotate 90 in the fixture
  await page.getByRole("button", { name: "Annotate" }).click();
  await page.getByRole("button", { name: "Rectangle" }).click();

  const p = await box(region);
  expect(p.width).toBeGreaterThan(p.height); // landscape: rotated
  await page.mouse.move(p.x + 100, p.y + 50);
  await page.mouse.down();
  await page.mouse.move(p.x + 200, p.y + 100, { steps: 4 });
  await page.mouse.move(p.x + 300, p.y + 150, { steps: 4 });
  await page.mouse.up();

  // Stored in unrotated PDF points: on /Rotate 90, screen x follows PDF y and screen y PDF x.
  await expect.poll(() => log.annotations.size).toBe(1);
  const [stored] = [...log.annotations.values()];
  const scale = p.height / 612; // CSS px per point at this zoom
  const rect = (stored.geometry as { rect: number[] }).rect;
  const expected = [50 / scale, 100 / scale, 150 / scale, 300 / scale];
  rect.forEach((v, i) => expect(v).toBeCloseTo(expected[i] ?? NaN, 0));
  expect(stored.page_index).toBe(96);

  const before = await offsetInPage(region);
  expect(before.left).toBeCloseTo(100, -0.5);
  expect(before.top).toBeCloseTo(50, -0.5);

  // Zoom in: the shape scales with the page and stays on the same spot of the page.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+=");
  await page.keyboard.press("Control+=");
  await expect.poll(async () => (await box(region)).height).toBeGreaterThan(p.height * 1.2);
  const zoomed = await offsetInPage(region);
  const ratio = zoomed.page.height / before.page.height;
  expect(zoomed.left).toBeCloseTo(before.left * ratio, -0.5);
  expect(zoomed.top).toBeCloseTo(before.top * ratio, -0.5);
  expect(zoomed.width).toBeCloseTo(before.width * ratio, -0.5);

  // Reload: it comes back from the server in the same place.
  region = await open(page, 97, 120);
  const reloaded = await offsetInPage(region);
  expect(reloaded.left).toBeCloseTo(before.left, -0.5);
  expect(reloaded.top).toBeCloseTo(before.top, -0.5);
});

test("highlight a text selection, then undo and redo", async ({ page }) => {
  await mockBackend(page, 20);
  const log = await mockAnnotations(page);
  const region = await open(page, 1, 20);
  await page.getByRole("button", { name: "Annotate" }).click();
  await page.getByRole("button", { name: "Highlight text" }).click();

  const word = region.locator(".textLayer").getByText("Page 1", { exact: true });
  const w = await box(word);
  await page.mouse.move(w.x + 1, w.y + w.height / 2);
  await page.mouse.down();
  await page.mouse.move(w.x + w.width - 1, w.y + w.height / 2, { steps: 6 });
  await page.mouse.up();

  const highlight = region.locator('[data-annotation-type="highlight"]');
  await expect(highlight).toHaveCount(1);
  await expect.poll(() => log.annotations.size).toBe(1);
  const [stored] = [...log.annotations.values()];
  const [[x0, y0, x1, y1] = []] = (stored.geometry as { rects: number[][] }).rects;
  // "Page 1" is drawn at x = 72, baseline y = 700, 36 pt.
  expect(x0).toBeGreaterThan(60);
  expect(x0).toBeLessThan(85);
  expect(x1).toBeGreaterThan(150);
  expect(y0).toBeLessThan(705);
  expect(y1).toBeGreaterThan(720);

  await page.keyboard.press("Control+z");
  await expect(highlight).toHaveCount(0);
  await expect.poll(() => log.requests.filter((r) => r.method === "DELETE").length).toBe(1);
  await page.keyboard.press("Control+y");
  await expect(highlight).toHaveCount(1);
  await expect.poll(() => log.requests.filter((r) => r.path.endsWith("/restore")).length).toBe(1);
});

test("comment on a page and mention someone", async ({ page }) => {
  await mockBackend(page, 5);
  const log = await mockAnnotations(page);
  await open(page, 1, 5);
  await page.getByRole("button", { name: "Comments" }).click();
  const panel = page.getByRole("complementary", { name: "Comments" });
  await panel.getByRole("button", { name: "Comment on page 1" }).click();

  const composer = panel.getByRole("combobox", { name: /Add a comment/ });
  await composer.pressSequentially("Please check this @Bo");
  await panel.getByRole("option", { name: /Bo Builder/ }).click();
  await composer.pressSequentially("thanks");
  await panel.getByRole("button", { name: "Comment", exact: true }).click();

  const thread = panel.getByRole("article", { name: "Thread on page 1" });
  await expect(thread).toBeVisible();
  await expect(thread.getByText("@Bo Builder")).toBeVisible();
  const created = log.requests.find((r) => r.method === "POST" && r.path.endsWith("/threads"));
  expect(created?.body?.body).toBe(`Please check this @[Bo Builder](user:${BO.id}) thanks`);

  await thread.getByRole("button", { name: "Resolve thread" }).click();
  await expect(panel.getByText("No comments yet.")).toBeVisible();
});

test("viewers can read but not annotate", async ({ page }) => {
  await mockBackend(page, 5, { role: "viewer" });
  await mockAnnotations(page);
  await open(page, 1, 5);
  await page.getByRole("button", { name: "Annotate" }).click();
  await expect(page.getByText("You can view this document but not annotate it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Rectangle" })).toHaveCount(0);
});
