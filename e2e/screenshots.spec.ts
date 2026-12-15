/**
 * README screenshots (docs/screenshots/*.png), taken against the mocked backend.
 * Skipped unless SCREENSHOTS=1:  SCREENSHOTS=1 PW_CHANNEL=chrome npx playwright test screenshots
 */
import { expect, test, type Page, type Route } from "@playwright/test";

import { mockAnnotations } from "./mockAnnotations";
import { DOC_ID, documentBody, mockBackend, user } from "./mockApi";

test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1 to refresh docs/screenshots");
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const at = "2026-12-15T10:00:00Z";
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `docs/screenshots/${name}.png`, animations: "disabled" });

async function viewer(page: Page) {
  await mockBackend(page, 3);
  await mockAnnotations(page);
  await page.route("**/api/v1/documents/*/form", (r) =>
    json(r, { document_id: DOC_ID, fields: [], values: {} }),
  );
  await page.route("**/api/v1/signatures", (r) => json(r, []));
  await page.route("**/api/v1/ai/status", (r) =>
    json(r, {
      enabled: true,
      model: "claude-opus-5-5",
      embeddings: true,
      tokens_used: 18_400,
      tokens_limit: 2_000_000,
    }),
  );
}

async function ready(page: Page) {
  const region = page.getByRole("region", { name: "Page 1 of 3" });
  await expect(region.locator("canvas")).not.toHaveClass(/opacity-0/, { timeout: 15_000 });
}

test("library", async ({ page }) => {
  await mockBackend(page, 3);
  const workspace = {
    id: user.id,
    name: "Ada's workspace",
    owner_id: user.id,
    my_role: "owner",
    created_at: at,
  };
  await page.route("**/api/v1/workspaces*", (r) =>
    json(r, { items: [workspace], next_cursor: null }),
  );
  await page.route("**/api/v1/folders*", (r) =>
    json(r, {
      items: ["Contracts", "Invoices", "Research"].map((name, i) => ({
        id: `0190c0de-0000-7000-8000-0000000f000${String(i)}`,
        workspace_id: user.id,
        parent_id: null,
        name,
        created_by: user.id,
        created_at: at,
      })),
      next_cursor: null,
    }),
  );
  const base = documentBody(3, 120_000, "owner");
  const names = [
    ["Annual report.pdf", 48, 2_400_000],
    ["Master services agreement.pdf", 12, 380_000],
    ["Invoice 2026-114.pdf", 2, 64_000],
    ["Board minutes – November.pdf", 7, 210_000],
    ["Scanned lease (OCR).pdf", 15, 5_800_000],
    ["Product brief v3.pdf", 9, 1_100_000],
  ] as const;
  await page.route(/\/api\/v1\/documents(\?.*)?$/, (r) =>
    json(r, {
      items: names.map(([name, pages, size], i) => ({
        ...base,
        id: `0190c0de-0000-7000-8000-0000000d000${String(i)}`,
        name,
        page_count: pages,
        size_bytes: size,
        is_scanned: i === 4,
        updated_at: `2026-12-1${String(5 - (i % 5))}T09:30:00Z`,
      })),
      next_cursor: null,
    }),
  );
  await page.goto("/");
  await expect(page.getByText("Master services agreement.pdf")).toBeVisible();
  await shot(page, "library");
});

test("viewer with annotate tools", async ({ page }) => {
  await viewer(page);
  await page.goto(`/d/${DOC_ID}`);
  await ready(page);
  await page.getByRole("button", { name: "Annotate" }).click();
  await page.getByRole("button", { name: "Rectangle" }).click();
  const box = await page.getByRole("region", { name: "Page 1 of 3" }).boundingBox();
  if (box) {
    await page.mouse.move(box.x + 80, box.y + 300);
    await page.mouse.down();
    await page.mouse.move(box.x + 420, box.y + 420, { steps: 5 });
    await page.mouse.up();
  }
  await page.getByRole("button", { name: "Comments" }).click();
  await page.waitForTimeout(800);
  await shot(page, "viewer");
});

test("AI assistant with a cited answer", async ({ page }) => {
  await viewer(page);
  const conv = "0190c0de-0000-7000-8000-00000000c001";
  await page.route(`**/api/v1/documents/${DOC_ID}/ai/conversations`, (r) =>
    json(r, [
      { id: conv, document_id: DOC_ID, title: "Termination terms", created_at: at, updated_at: at },
    ]),
  );
  await page.route(`**/api/v1/ai/conversations/${conv}/messages`, (r) =>
    json(r, [
      {
        id: "m1",
        role: "user",
        content: "What is the notice period, and where do questions go?",
        citations: [],
        model: null,
        tokens_in: 0,
        tokens_out: 0,
        created_at: at,
      },
      {
        id: "m2",
        role: "assistant",
        content:
          "Either party can end the agreement with 30 days' written notice. Questions about the agreement go to the legal team at the address on the last page.",
        citations: [
          {
            page: 2,
            chunk_id: "c2",
            snippet:
              "Either party may terminate this agreement with thirty (30) days written notice",
            spans: [[0, 64]],
          },
          {
            page: 3,
            chunk_id: "c3",
            snippet: "Questions regarding this agreement should be addressed to Legal",
            spans: [[65, 151]],
          },
        ],
        model: "claude-opus-5-5",
        tokens_in: 4100,
        tokens_out: 120,
        created_at: at,
      },
    ]),
  );
  await page.goto(`/d/${DOC_ID}`);
  await ready(page);
  await page.getByRole("button", { name: "AI assistant" }).click();
  await expect(page.getByRole("button", { name: "Source 2: page 3" }).first()).toBeVisible();
  await shot(page, "ai");
});

test("fill and sign", async ({ page }) => {
  await viewer(page);
  await page.goto(`/d/${DOC_ID}`);
  await ready(page);
  await page.getByRole("button", { name: "Fill & Sign" }).click();
  await page.waitForTimeout(500);
  await shot(page, "fillsign");
});
