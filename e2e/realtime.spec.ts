/**
 * Phase 5 acceptance: two browsers see each other's highlights within 500 ms, and a client
 * that reconnects resyncs what it missed. Plus presence (avatars, live cursors) and
 * notifications arriving live. Two browser contexts share one mocked server and gateway.
 */
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

import { BO, mockAnnotations, newLog, type AnnotationLog } from "./mockAnnotations";
import { DOC_ID, mockBackend, user } from "./mockApi";
import { MockHub, mockInbox } from "./mockRealtime";

const LIVE_BUDGET_MS = 500;

async function person(
  browser: Browser,
  who: { id: string; name: string; email: string },
  hub: MockHub,
  log: AnnotationLog,
): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await mockBackend(page, 6, { me: who, hub, role: "editor" });
  await mockAnnotations(page, { log, hub, me: { id: who.id, name: who.name } });
  return page;
}

async function openDocument(page: Page): Promise<Locator> {
  await page.goto(`/d/${DOC_ID}`);
  await expect(page.getByLabel("Page number")).toHaveValue("1", { timeout: 15_000 });
  const region = page.getByRole("region", { name: "Page 1 of 6" });
  await expect(region.locator("canvas")).not.toHaveClass(/opacity-0/, { timeout: 15_000 });
  return region;
}

async function highlightWord(page: Page, region: Locator, text: string): Promise<void> {
  await page.getByRole("button", { name: "Annotate" }).click();
  await page.getByRole("button", { name: "Highlight text" }).click();
  const word = region.locator(".textLayer").getByText(text, { exact: true });
  const w = await word.boundingBox();
  if (!w) throw new Error("word not visible");
  await page.mouse.move(w.x + 1, w.y + w.height / 2);
  await page.mouse.down();
  await page.mouse.move(w.x + w.width - 1, w.y + w.height / 2, { steps: 6 });
  await page.mouse.up();
}

test("two browsers see each other's highlights within 500 ms, with presence", async ({
  browser,
}) => {
  const hub = new MockHub();
  const log = newLog();
  const ada = await person(browser, user, hub, log);
  const bo = await person(browser, BO, hub, log);
  const adaPage = await openDocument(ada);
  const boPage = await openDocument(bo);

  // Presence: each sees the other in the top bar.
  await expect(ada.getByRole("button", { name: /^Bo Builder, on page 1/ })).toBeVisible();
  await expect(bo.getByRole("button", { name: /^Ada Lovelace, on page 1/ })).toBeVisible();
  await expect(ada.getByRole("group", { name: "2 people viewing this document" })).toBeVisible();

  // Ada highlights; Bo sees it without reloading, within the budget.
  await highlightWord(ada, adaPage, "Page 1");
  const onBo = boPage.locator('[data-annotation-type="highlight"]');
  await expect(onBo).toHaveCount(1, { timeout: LIVE_BUDGET_MS });
  const created = log.requests.find((r) => r.method === "POST" && r.path.endsWith("/annotations"));
  expect(created).toBeDefined();
  expect(Date.now() - (created?.at ?? 0)).toBeLessThan(LIVE_BUDGET_MS * 2); // incl. assertion
  // …and the other way round.
  await highlightWord(bo, boPage, "Page 1");
  await expect(adaPage.locator('[data-annotation-type="highlight"]')).toHaveCount(2, {
    timeout: LIVE_BUDGET_MS,
  });

  // Live cursor: Bo points at the page; Ada sees "Bo Builder" there.
  const b = await boPage.boundingBox();
  if (!b) throw new Error("page not visible");
  await bo.mouse.move(b.x + 200, b.y + 300, { steps: 3 });
  const cursor = adaPage.getByTestId("remote-cursor");
  await expect(cursor).toHaveCount(1);
  await expect(cursor).toContainText("Bo Builder");
  // Same spot of the page (both at the same zoom here; positions travel in PDF points).
  // Poll: the cursor already exists from Bo's highlight drag and moves when the update lands.
  const offset = async () => {
    const a = await adaPage.boundingBox();
    const c = await cursor.boundingBox();
    return a && c ? [Math.round(c.x - a.x), Math.round(c.y - a.y)] : null;
  };
  await expect.poll(offset).toEqual([200, 300]);

  // Bo goes back to the file list: the viewer leaves the room; Ada's avatars and cursors update.
  await bo.getByRole("button", { name: "Main menu" }).click();
  await bo.getByRole("menuitem", { name: "Back to files" }).click();
  await expect(bo).toHaveURL(/\/$/);
  await expect(
    ada.getByRole("group", { name: "Only you are viewing this document" }),
  ).toBeVisible();
  await expect(cursor).toHaveCount(0);
  await ada.context().close();
  await bo.context().close();
});

test("a client that reconnects resyncs what it missed", async ({ browser }) => {
  const hub = new MockHub();
  const log = newLog();
  const ada = await person(browser, user, hub, log);
  const bo = await person(browser, BO, hub, log);
  const adaPage = await openDocument(ada);
  const boPage = await openDocument(bo);
  await expect(bo.getByRole("button", { name: /^Ada Lovelace/ })).toBeVisible();

  await highlightWord(ada, adaPage, "Page 1");
  await expect(boPage.locator('[data-annotation-type="highlight"]')).toHaveCount(1);

  // The gateway goes away. Ada keeps working (the REST API is up); Bo hears nothing.
  hub.down();
  await expect(bo.getByRole("status").filter({ hasText: "Reconnecting…" })).toBeVisible();
  await ada.keyboard.press("Control+z"); // deletes the highlight
  await expect(adaPage.locator('[data-annotation-type="highlight"]')).toHaveCount(0);
  await ada.getByRole("button", { name: "Rectangle" }).click();
  const p = await adaPage.boundingBox();
  if (!p) throw new Error("page not visible");
  await ada.mouse.move(p.x + 100, p.y + 400);
  await ada.mouse.down();
  await ada.mouse.move(p.x + 250, p.y + 500, { steps: 5 });
  await ada.mouse.up();
  await expect.poll(() => log.annotations.size).toBe(2);
  // Still stale on Bo's screen.
  await expect(boPage.locator('[data-annotation-type="highlight"]')).toHaveCount(1);
  await expect(boPage.locator('[data-annotation-type="rectangle"]')).toHaveCount(0);

  // Back up: Bo reconnects on its own, rejoins and fetches the changes with ?since=.
  hub.up();
  await expect(boPage.locator('[data-annotation-type="rectangle"]')).toHaveCount(1, {
    timeout: 15_000,
  });
  await expect(boPage.locator('[data-annotation-type="highlight"]')).toHaveCount(0);
  await expect(bo.getByRole("status").filter({ hasText: "Reconnecting…" })).toHaveCount(0);
  const resync = log.requests.filter((r) => r.method === "GET" && r.path.endsWith("/annotations"));
  expect(resync.length).toBeGreaterThan(2);

  // Live again after the reconnect.
  await highlightWord(ada, adaPage, "Page 1");
  await expect(boPage.locator('[data-annotation-type="highlight"]')).toHaveCount(1, {
    timeout: LIVE_BUDGET_MS,
  });
  await ada.context().close();
  await bo.context().close();
});

test("a mention arrives live: toast, unread badge, and a link to the thread", async ({ page }) => {
  const hub = new MockHub();
  await mockBackend(page, 3, { hub });
  await mockAnnotations(page, { hub });
  const inbox = await mockInbox(page);
  await page.goto("/");
  await expect.poll(() => hub.connections).toBe(1);
  const bell = page.getByRole("button", { name: "Notifications" });
  await expect(bell).toBeVisible();

  const note = {
    id: "0190c0de-0000-7000-8000-00000000n001",
    type: "comment.mention",
    payload: {
      document_id: DOC_ID,
      document_name: "Annual report.pdf",
      thread_id: "thread-1",
      actor: { id: BO.id, name: "Bo Builder" },
      excerpt: "@Ada Lovelace can you check this?",
    },
    read_at: null,
    created_at: new Date().toISOString(),
  };
  inbox.push(note);
  hub.toUser(user.id, "notification.new", note);

  await expect(page.getByText("Bo Builder mentioned you in Annual report.pdf")).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications, 1 unread" })).toBeVisible();
  await page.getByRole("button", { name: "Notifications, 1 unread" }).click();
  await page.getByRole("menuitem", { name: /mentioned you in Annual report.pdf/ }).click();
  await expect(page).toHaveURL(new RegExp(`/d/${DOC_ID}`));
  await expect(page.getByRole("complementary", { name: "Comments" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications" })).toBeVisible();
});
