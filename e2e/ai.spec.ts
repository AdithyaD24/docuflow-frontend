import { expect, test, type Page, type Route } from "@playwright/test";

import { mockAnnotations } from "./mockAnnotations";
import { DOC_ID, mockBackend } from "./mockApi";

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const CONV = "0190c0de-0000-7000-8000-00000000c001";
const at = "2026-12-15T10:00:00Z";

function message(id: string, role: "user" | "assistant", content: string, citations: unknown[]) {
  return { id, role, content, citations, model: null, tokens_in: 0, tokens_out: 0, created_at: at };
}

const ANSWER = "The notice period is 30 days.";
const CITATIONS = [
  { page: 2, chunk_id: "chunk-2", snippet: "Either party may terminate", spans: [[0, 29]] },
];

async function mockAi(page: Page, enabled = true) {
  await page.route("**/api/v1/ai/status", (r) =>
    json(r, {
      enabled,
      model: enabled ? "claude-opus-5-5" : null,
      embeddings: false,
      tokens_used: 1000,
      tokens_limit: 100000,
    }),
  );
  const conversations: unknown[] = [];
  const stored: unknown[] = [];
  await page.route(`**/api/v1/documents/${DOC_ID}/ai/conversations`, (r) => {
    if (r.request().method() === "POST") {
      const c = { id: CONV, document_id: DOC_ID, title: "Chat", created_at: at, updated_at: at };
      conversations.push(c);
      return json(r, c, 201);
    }
    return json(r, conversations);
  });
  const asked: unknown[] = [];
  await page.route(`**/api/v1/ai/conversations/${CONV}/messages`, (r) => {
    if (r.request().method() !== "POST") return json(r, stored);
    const body = r.request().postDataJSON() as { content: string };
    asked.push(body);
    const question = message("m1", "user", body.content, []);
    const answer = message("m2", "assistant", ANSWER, CITATIONS);
    stored.push(question, answer);
    const events: [string, unknown][] = [
      ["question", { message: question }],
      ["status", { state: "reading" }],
      ["delta", { text: "The notice period " }],
      ["delta", { text: "is 30 days." }],
      ["done", { message: answer }],
    ];
    const sse = events
      .map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
      .join(": ping\n\n");
    return r.fulfill({ status: 200, contentType: "text/event-stream", body: sse });
  });
  return asked;
}

function job(id: string, result: Record<string, unknown>) {
  return {
    id,
    job_type: "ai_summary",
    status: "succeeded",
    progress: 100,
    document_id: DOC_ID,
    result,
    error: null,
    created_at: at,
    started_at: null,
    finished_at: null,
  };
}

async function open(page: Page) {
  await page.goto(`/d/${DOC_ID}`);
  await expect(page.getByRole("region", { name: "Page 1 of 3" })).toBeVisible();
}

test("chat answers stream in with citations that jump to the cited page", async ({ page }) => {
  await mockBackend(page, 3);
  await mockAnnotations(page);
  const asked = await mockAi(page);
  await open(page);

  await page.getByRole("button", { name: "AI assistant" }).click();
  const panel = page.getByRole("complementary", { name: "AI assistant" });
  await expect(panel).toBeVisible();
  await panel.getByRole("textbox", { name: "Ask about this document" }).fill("Notice period?");
  await panel.getByRole("button", { name: "Send" }).click();

  await expect(panel.getByText(ANSWER)).toBeVisible();
  expect(asked).toEqual([{ content: "Notice period?" }]);
  await panel.getByRole("button", { name: "Source 1: page 2" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("Either party may terminate");
  await expect(page.getByRole("region", { name: "Page 2 of 3" })).toBeInViewport();
});

test("summary and extraction run as jobs", async ({ page }) => {
  await mockBackend(page, 3);
  await mockAnnotations(page);
  await mockAi(page);
  await page.route(`**/api/v1/documents/${DOC_ID}/ai/summary`, (r) =>
    json(r, { job_id: "job-sum", cached: false }, 202),
  );
  await page.route("**/api/v1/jobs/job-sum", (r) =>
    json(
      r,
      job("job-sum", {
        kind: "summary",
        summary: "A three-page service agreement.",
        truncated: false,
        pages_covered: 3,
      }),
    ),
  );
  await page.route(`**/api/v1/documents/${DOC_ID}/ai/extract`, (r) =>
    json(r, { job_id: "job-ext", cached: false }, 202),
  );
  await page.route("**/api/v1/jobs/job-ext", (r) =>
    json(
      r,
      job("job-ext", {
        kind: "extract",
        fields: [{ field: "Amount", value: "1,200 EUR", page: 3, quote: "Amount: 1,200 EUR" }],
      }),
    ),
  );
  await open(page);

  await page.getByRole("button", { name: "Explore" }).click();
  await page.getByRole("button", { name: "Summarize" }).click();
  const panel = page.getByRole("complementary", { name: "AI assistant" });
  await panel.getByRole("button", { name: "Summarize" }).click();
  await expect(panel.getByText("A three-page service agreement.")).toBeVisible();

  await panel.getByRole("tab", { name: "Extract" }).click();
  await panel.getByRole("textbox").first().fill("Amount");
  await panel.getByRole("button", { name: "Extract", exact: true }).click();
  await expect(panel.getByText("1,200 EUR")).toBeVisible();
});

test("suggested redactions become redaction marks", async ({ page }) => {
  await mockBackend(page, 3);
  const log = await mockAnnotations(page);
  await mockAi(page);
  await page.route(`**/api/v1/documents/${DOC_ID}/ai/redaction-suggestions`, (r) =>
    json(r, { job_id: "job-pii", cached: false }, 202),
  );
  await page.route("**/api/v1/jobs/job-pii", (r) =>
    json(
      r,
      job("job-pii", {
        kind: "redaction",
        suggestions: [
          {
            page_index: 0,
            text: "ada@example.com",
            category: "email",
            reason: "",
            rects: [[72, 700, 180, 712]],
          },
          {
            page_index: 1,
            text: "+44 20 7946 0000",
            category: "phone",
            reason: "",
            rects: [[72, 680, 170, 692]],
          },
        ],
        unmatched: [],
      }),
    ),
  );
  await open(page);

  await page.getByRole("button", { name: "Security" }).click();
  await page.getByRole("button", { name: "Suggest redactions with AI" }).click();
  const dialog = page.getByRole("dialog", { name: "Suggested redactions" });
  await expect(dialog.getByText("ada@example.com")).toBeVisible();
  await dialog.getByRole("checkbox").nth(1).uncheck();
  await dialog.getByRole("button", { name: "Mark 1 for redaction" }).click();

  await expect.poll(() => [...log.annotations.values()].length).toBe(1);
  const [mark] = [...log.annotations.values()];
  expect(mark.type).toBe("redaction");
  expect(mark.geometry).toEqual({ rects: [[72, 700, 180, 712]] });
  await expect(page.getByRole("button", { name: /Apply redactions \(1\)/ })).toBeVisible();
});

test("with AI turned off the app still works and says so", async ({ page }) => {
  await mockBackend(page, 3);
  await mockAnnotations(page);
  await mockAi(page, false);
  await open(page);

  await page.getByRole("button", { name: "AI assistant" }).click();
  await expect(page.getByText("AI is turned off")).toBeVisible();
  await page.getByRole("button", { name: "Security" }).click();
  await expect(page.getByRole("button", { name: "Suggest redactions with AI" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark area for redaction" })).toBeEnabled();
});
