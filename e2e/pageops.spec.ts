import { expect, test, type Page, type Route } from "@playwright/test";

import { mockAnnotations } from "./mockAnnotations";
import { DOC_ID, mockBackend, user } from "./mockApi";

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

function jobBody(id: string, status: string, result: Record<string, unknown> | null = null) {
  return {
    id,
    job_type: "organize",
    status,
    progress: status === "succeeded" ? 100 : 40,
    document_id: DOC_ID,
    result,
    error: null,
    created_at: "2026-12-14T00:00:00Z",
    started_at: null,
    finished_at: null,
  };
}

/** A job that reports `running` once, then succeeds with `result`. */
async function mockJob(page: Page, id: string, result: Record<string, unknown>) {
  let polls = 0;
  await page.route(`**/api/v1/jobs/${id}`, (r) =>
    json(r, jobBody(id, polls++ === 0 ? "running" : "succeeded", result)),
  );
}

async function openViewer(page: Page, pages = 4) {
  await mockBackend(page, pages);
  await mockAnnotations(page);
  await page.goto(`/d/${DOC_ID}`);
  await expect(page.getByRole("region", { name: `Page 1 of ${String(pages)}` })).toBeVisible();
}

test("organize: delete and rotate in the grid, applied as one idempotent job", async ({ page }) => {
  const requests: { body: unknown; key: string | undefined }[] = [];
  await page.route(`**/api/v1/documents/${DOC_ID}/pages/organize`, (r) => {
    requests.push({
      body: r.request().postDataJSON(),
      key: r.request().headers()["idempotency-key"],
    });
    return json(r, { job_id: "job-organize" }, 202);
  });
  await mockJob(page, "job-organize", { version_number: 2, page_count: 3 });
  await openViewer(page);

  await page.getByRole("button", { name: "Organize", exact: false }).first().click();
  const grid = page.getByRole("list", { name: "Pages" });
  await expect(grid.getByRole("button")).toHaveCount(4);
  const apply = page.getByRole("button", { name: "Apply changes" });
  await expect(apply).toBeDisabled();

  await grid.getByRole("button", { name: /^Page 2\b/ }).click();
  await page.getByRole("button", { name: "Delete or keep selected pages" }).click();
  await expect(grid.getByRole("button", { name: /^Page 2 \(will be deleted\)/ })).toBeVisible();
  await grid.getByRole("button", { name: /^Page 4\b/ }).click();
  await page.getByRole("button", { name: "Rotate selected right" }).click();
  await expect(page.getByText("3 of 4 pages").or(page.getByText("1 selected"))).toBeVisible();

  await apply.click();
  await expect(page.getByText("Saved as version 2")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]?.body).toEqual({
    pages: [
      { page: 1, rotate: 0 },
      { page: 3, rotate: 0 },
      { page: 4, rotate: 90 },
    ],
  });
  expect(requests[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
});

test("download with annotations runs an export job and saves its file", async ({ page }) => {
  let exportBody: unknown;
  await page.route(`**/api/v1/documents/${DOC_ID}/export`, (r) => {
    exportBody = r.request().postDataJSON();
    return json(r, { job_id: "job-export" }, 202);
  });
  await mockJob(page, "job-export", { annotations: 2, flatten: false });
  await page.route("**/api/v1/jobs/job-export/download", (r) =>
    json(r, {
      url: "http://storage.test/export.pdf",
      file_name: "Annual report (annotated).pdf",
      expires_in: 300,
    }),
  );
  await openViewer(page);
  // Exported files are attachments, so the browser downloads instead of navigating.
  await page.route("http://storage.test/export.pdf", (r) =>
    r.fulfill({
      status: 200,
      body: "%PDF-1.7\n%%EOF\n",
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="Annual report (annotated).pdf"',
      },
    }),
  );

  await page.getByRole("button", { name: "More actions" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Download with annotations" }).click();
  expect((await download).suggestedFilename()).toBe("Annual report (annotated).pdf");
  expect(exportBody).toEqual({ flatten: false });
  await expect(page.getByText("Your download is starting")).toBeVisible();
});

test("version history lists versions and restores an old one", async ({ page }) => {
  const version = (n: number, summary: string) => ({
    id: `0190c0de-0000-7000-8000-00000000070${String(n)}`,
    version_number: n,
    size_bytes: 2048,
    page_count: 4,
    sha256: null,
    change_summary: summary,
    created_by: user.id,
    created_at: "2026-12-13T00:00:00Z",
  });
  await page.route(`**/api/v1/documents/${DOC_ID}/versions`, (r) =>
    json(r, [version(1, "Original upload"), version(2, "Organized pages")]),
  );
  const restored: string[] = [];
  await page.route(`**/api/v1/documents/${DOC_ID}/versions/*/restore`, (r) => {
    restored.push(new URL(r.request().url()).pathname.split("/").at(-2) ?? "");
    return json(r, { job_id: "job-restore" }, 202);
  });
  await mockJob(page, "job-restore", { version_number: 3 });
  await openViewer(page);

  await page.getByRole("button", { name: /^Edited/ }).click();
  const panel = page.getByRole("complementary", { name: "Version history" });
  await expect(panel.getByText("Original upload · 4 pages")).toBeVisible();
  // Newest first. The mock's current version is 1: it can't be restored onto itself.
  await expect(panel.getByRole("listitem").first()).toContainText("Version 2");
  await expect(panel.getByRole("button", { name: "Restore version 1" })).toHaveCount(0);
  await expect(panel.getByText("Current")).toBeVisible();

  await panel.getByRole("button", { name: "Restore version 2" }).click();
  await expect(page.getByText("Restored as version 3")).toBeVisible();
  expect(restored).toEqual(["2"]);
});
