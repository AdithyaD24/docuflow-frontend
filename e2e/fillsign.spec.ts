import { expect, test, type Page, type Route } from "@playwright/test";

import { mockAnnotations } from "./mockAnnotations";
import { DOC_ID, documentBody, mockBackend, user } from "./mockApi";

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** Fields on page 1 of the 612×792 fixture, in PDF points (y up). */
const FIELDS = [
  {
    name: "full_name",
    type: "text",
    page_index: 0,
    rect: [72, 692, 300, 712],
    options: [],
    export_value: null,
    default_value: null,
    read_only: false,
    required: true,
    multiline: false,
    max_length: 40,
  },
  {
    name: "agree",
    type: "checkbox",
    page_index: 0,
    rect: [72, 600, 86, 614],
    options: [],
    export_value: "Yes",
    default_value: false,
    read_only: false,
    required: false,
    multiline: false,
    max_length: null,
  },
  {
    name: "country",
    type: "choice",
    page_index: 0,
    rect: [72, 560, 220, 580],
    options: ["India", "France", "Peru"],
    export_value: null,
    default_value: "India",
    read_only: false,
    required: false,
    multiline: false,
    max_length: null,
  },
];

async function mockForm(page: Page) {
  const puts: unknown[] = [];
  let values: Record<string, unknown> = {};
  await page.route(`**/api/v1/documents/${DOC_ID}/form`, (r) => {
    if (r.request().method() === "PUT") {
      const body = r.request().postDataJSON() as { values: Record<string, unknown> };
      puts.push(body);
      values = { ...values, ...body.values };
    }
    return json(r, { document_id: DOC_ID, fields: FIELDS, values });
  });
  return puts;
}

async function openViewer(page: Page, role: "viewer" | "editor" | "owner" = "owner") {
  await mockBackend(page, 3, { role });
  const log = await mockAnnotations(page);
  await page.route("**/api/v1/signatures", (r) => json(r, []));
  return log;
}

async function waitForPage(page: Page) {
  const region = page.getByRole("region", { name: "Page 1 of 3" });
  await expect(region).toBeVisible();
  await expect(region.locator("canvas")).not.toHaveClass(/opacity-0/, { timeout: 15_000 });
  return region;
}

test("form fields sit on the page and save their values", async ({ page }) => {
  await openViewer(page);
  const puts = await mockForm(page);
  await page.goto(`/d/${DOC_ID}`);
  const region = await waitForPage(page);

  const name = page.getByRole("textbox", { name: "Full name" });
  await expect(name).toBeVisible();
  // Placed from PDF points: x 72 pt from the left, top at 792 − 712 = 80 pt from the top.
  const p = await region.boundingBox();
  const b = await name.boundingBox();
  if (!p || !b) throw new Error("not visible");
  const scale = p.width / 612;
  expect(b.x - p.x).toBeCloseTo(72 * scale, 0);
  expect(b.y - p.y).toBeCloseTo(80 * scale, 0);
  expect(b.width).toBeCloseTo(228 * scale, 0);

  await expect(page.getByRole("combobox", { name: "Country" })).toHaveValue("India");
  await name.fill("Ada Lovelace");
  await name.press("Enter");
  await page.getByRole("checkbox", { name: "Agree" }).check();
  await page.getByRole("combobox", { name: "Country" }).selectOption("Peru");
  await expect.poll(() => puts.length).toBe(3);
  expect(puts).toEqual([
    { values: { full_name: "Ada Lovelace" } },
    { values: { agree: true } },
    { values: { country: "Peru" } },
  ]);

  await page.getByRole("button", { name: "Fill & Sign" }).click();
  await expect(page.getByText("3 form fields")).toBeVisible();
});

test("viewers see form values but can't change them or sign", async ({ page }) => {
  await openViewer(page, "viewer");
  await mockForm(page);
  await page.goto(`/d/${DOC_ID}`);
  await waitForPage(page);
  await expect(page.getByRole("textbox", { name: "Full name" })).toBeDisabled();
  await expect(page.getByRole("checkbox", { name: "Agree" })).toBeDisabled();
  await page.getByRole("button", { name: "Fill & Sign" }).click();
  await expect(page.getByRole("button", { name: "Add signature" })).toBeDisabled();
  await expect(page.getByText("3 form fields (view only)")).toBeVisible();
});

test("type a signature, save it, and place it with one click", async ({ page }) => {
  const log = await openViewer(page);
  await mockForm(page);
  const created: unknown[] = [];
  await page.route("**/api/v1/signatures", (r) => {
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      created.push(body);
      return json(
        r,
        {
          id: "sig-1",
          kind: body.kind,
          strokes: body.strokes ?? null,
          text: body.text ?? null,
          aspect_ratio: body.aspect_ratio,
          created_at: "2026-12-16T00:00:00Z",
        },
        201,
      );
    }
    return json(r, []);
  });
  await page.goto(`/d/${DOC_ID}`);
  const region = await waitForPage(page);

  await page.getByRole("button", { name: "Fill & Sign" }).click();
  await page.getByRole("button", { name: "Add signature" }).click();
  const dialog = page.getByRole("dialog", { name: "Your signature" });
  await dialog.getByRole("tab", { name: "Type" }).click();
  await dialog.getByLabel("Type your name").fill("Ada Lovelace");
  await dialog.getByRole("button", { name: "Save and place" }).click();
  await expect(dialog).toBeHidden();
  expect(created).toEqual([{ kind: "typed", text: "Ada Lovelace", aspect_ratio: 6.6 }]);
  await expect(page.getByText("Click on a page to place it")).toBeVisible();

  const p = await region.boundingBox();
  if (!p) throw new Error("page not visible");
  await page.mouse.click(p.x + 300, p.y + 400);
  await expect.poll(() => log.annotations.size).toBe(1);
  const [placed] = [...log.annotations.values()];
  expect(placed.type).toBe("signature");
  expect(placed.content).toBe("Ada Lovelace");
  const rect = (placed.geometry as { rect: number[] }).rect;
  expect((rect[2] ?? 0) - (rect[0] ?? 0)).toBeCloseTo(160, 0);
  await expect(region.locator('[data-signature="typed"]')).toContainText("Ada Lovelace");
  // The tool is put away after placing.
  await expect(page.getByText("Click on a page to place it")).toHaveCount(0);
});

test("draw a signature on the pad", async ({ page }) => {
  await openViewer(page);
  await mockForm(page);
  let body: { kind?: string; strokes?: number[][][]; aspect_ratio?: number } = {};
  await page.route("**/api/v1/signatures", (r) => {
    if (r.request().method() !== "POST") return json(r, []);
    body = r.request().postDataJSON() as typeof body;
    return json(r, { id: "sig-2", text: null, created_at: "2026-12-16T00:00:00Z", ...body }, 201);
  });
  await page.goto(`/d/${DOC_ID}`);
  await waitForPage(page);
  await page.getByRole("button", { name: "Fill & Sign" }).click();
  await page.getByRole("button", { name: "Add signature" }).click();
  const pad = page.getByRole("img", { name: /Signature pad/ });
  const b = await pad.boundingBox();
  if (!b) throw new Error("pad not visible");
  await page.mouse.move(b.x + 40, b.y + 100);
  await page.mouse.down();
  await page.mouse.move(b.x + 120, b.y + 40, { steps: 5 });
  await page.mouse.move(b.x + 220, b.y + 110, { steps: 5 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Save and place" }).click();
  await expect.poll(() => body.kind).toBe("drawn");
  const points = (body.strokes ?? []).flat();
  expect(points.length).toBeGreaterThan(5);
  for (const [u = -1, v = -1] of points) {
    expect(u).toBeGreaterThanOrEqual(0);
    expect(u).toBeLessThanOrEqual(1);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  }
  expect(body.aspect_ratio).toBeGreaterThan(2);
});

test("a scanned document offers Make searchable (OCR job)", async ({ page }) => {
  await openViewer(page);
  await mockForm(page);
  const doc = { ...documentBody(3, 4096, "owner"), is_scanned: true };
  await page.route(`**/api/v1/documents/${DOC_ID}`, (r) => json(r, doc));
  let ocrBody: unknown;
  await page.route(`**/api/v1/documents/${DOC_ID}/ocr`, (r) => {
    ocrBody = r.request().postDataJSON();
    return json(r, { job_id: "job-ocr" }, 202);
  });
  await page.route("**/api/v1/jobs/job-ocr", (r) =>
    json(r, {
      id: "job-ocr",
      job_type: "ocr",
      status: "succeeded",
      progress: 100,
      document_id: DOC_ID,
      result: { version_number: 2 },
      error: null,
      created_at: "2026-12-16T00:00:00Z",
      started_at: null,
      finished_at: null,
    }),
  );
  await page.goto(`/d/${DOC_ID}`);
  await waitForPage(page);
  await page.getByRole("button", { name: "Fill & Sign" }).click();
  await page.getByRole("button", { name: "Make searchable" }).click();
  await expect(page.getByText("Searchable now (version 2)")).toBeVisible();
  expect(ocrBody).toEqual({ language: "eng" });
});

test("global search shows page snippets and opens the page with the word found", async ({
  page,
}) => {
  await openViewer(page);
  await mockForm(page);
  const workspace = {
    id: user.id,
    name: "Ada's workspace",
    owner_id: user.id,
    my_role: "owner",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  await page.route("**/api/v1/workspaces?*", (r) =>
    json(r, { items: [workspace], next_cursor: null }),
  );
  await page.route("**/api/v1/folders?*", (r) => json(r, []));
  await page.route("**/api/v1/documents?*", (r) => json(r, { items: [], next_cursor: null }));
  const queries: string[] = [];
  await page.route("**/api/v1/search?*", (r) => {
    queries.push(new URL(r.request().url()).searchParams.get("q") ?? "");
    return json(r, {
      query: "zanzibar",
      documents: [],
      pages: [
        {
          document_id: DOC_ID,
          document_name: "Annual report.pdf",
          page_number: 2,
          snippet: "shipped by <b>Zanzibar</b> Logistics in March",
          highlights: [[14, 22]],
        },
      ],
    });
  });

  await page.goto("/");
  await page.getByRole("searchbox", { name: "Search documents" }).fill("zanzibar");
  const results = page.getByRole("region", { name: "Matches inside documents" });
  const hit = results.getByRole("link", { name: /Annual report\.pdf · page 2/ });
  await expect(hit).toBeVisible();
  // The snippet is text: the API's characters show as typed, the match is a <mark>.
  await expect(results.locator("mark")).toHaveText("Zanzibar");
  await expect(results.getByText("<b>", { exact: false })).toBeVisible();
  expect(queries.at(-1)).toBe("zanzibar");

  await hit.click();
  await expect(page).toHaveURL(new RegExp(`/d/${DOC_ID}$`));
  await expect(page.getByRole("region", { name: "Page 2 of 3" })).toBeInViewport();
  await expect(page.getByRole("searchbox", { name: /Find in document/i })).toHaveValue("zanzibar");
});
