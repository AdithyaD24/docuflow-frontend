import { readFileSync } from "node:fs";

import type { Page, Route } from "@playwright/test";

import { makePdf } from "./makePdf";
import { MockHub, mockInbox } from "./mockRealtime";

export const DOC_ID = "0190c0de-0000-7000-8000-000000000500";
export const user = {
  id: "0190c0de-0000-7000-8000-0000000000aa",
  email: "ada@example.com",
  name: "Ada Lovelace",
  email_verified: true,
  created_at: "2026-01-01T00:00:00Z",
};

/** The document detail the API returns for the fixture (also served to share-link guests). */
export function documentBody(
  pageCount: number,
  sizeBytes: number,
  role: "viewer" | "commenter" | "editor" | "owner",
) {
  const pdf = { length: sizeBytes };
  return {
    id: DOC_ID,
    workspace_id: user.id,
    folder_id: null,
    owner_id: user.id,
    name: "Annual report.pdf",
    status: "ready",
    page_count: pageCount,
    size_bytes: pdf.length,
    is_scanned: false,
    current_version_id: user.id,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
    deleted_at: null,
    my_permission: role,
    current_version: {
      id: user.id,
      version_number: 1,
      size_bytes: pdf.length,
      page_count: pageCount,
      sha256: null,
      change_summary: null,
      created_by: user.id,
      created_at: "2026-01-01T00:00:00Z",
    },
    pages: Array.from({ length: pageCount }, (_, i) => ({
      page_index: i,
      width_pt: 612,
      height_pt: 792,
      rotation: (i + 1) % 97 === 0 ? 90 : 0,
      thumbnail_url: null,
    })),
  };
}

/** Network model for the fake object store: per-request latency, shared bandwidth, and the
 * browser's 6-connections-per-host limit. Keeps "first page before whole file" meaningful. */
const LATENCY_MS = 40;
const BYTES_PER_MS = 20_000; // ~20 MB/s
const MAX_PARALLEL = 6;

function createLink() {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(bytes: number, send: () => Promise<T>): Promise<T> => {
    if (active >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r));
    active += 1;
    try {
      await new Promise((r) => setTimeout(r, LATENCY_MS + (bytes / BYTES_PER_MS) * active));
      return await send();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}

export interface MockStats {
  rangeRequests: number;
  bytesServed: number;
  fileSize: number;
  viewUrlRequests: number;
}

/** A fake backend + object store for the viewer (no network, deterministic). */
export async function mockBackend(
  page: Page,
  pageCount = 500,
  {
    role = "owner",
    me = user,
    hub = new MockHub(),
  }: {
    role?: "viewer" | "commenter" | "editor" | "owner";
    /** Who is signed in (a second person in multi-user tests). */
    me?: { id: string; name: string; email: string };
    /** The realtime gateway; tests that share one see each other's events. */
    hub?: MockHub;
  } = {},
): Promise<MockStats> {
  // PDF_FIXTURE lets a local run use a qpdf-linearized file, like the ones ingest produces.
  const pdf = process.env.PDF_FIXTURE
    ? readFileSync(process.env.PDF_FIXTURE)
    : makePdf(pageCount, { rotateEvery: 97 });
  const stats: MockStats = {
    rangeRequests: 0,
    bytesServed: 0,
    fileSize: pdf.length,
    viewUrlRequests: 0,
  };
  const link = createLink();
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

  await page
    .context()
    .addCookies([{ name: "docuflow_csrf", value: "csrf", url: "http://localhost:4173" }]);

  const signedIn = { ...user, ...me };
  await page.route("**/api/v1/auth/refresh", (r) =>
    json(r, { access_token: "tok", token_type: "bearer", expires_in: 900, user: signedIn }),
  );
  await hub.attach(page, { id: signedIn.id, name: signedIn.name });
  await mockInbox(page);
  await page.route(`**/api/v1/documents/${DOC_ID}`, (r) =>
    json(r, documentBody(pageCount, pdf.length, role)),
  );
  await page.route(`**/api/v1/documents/${DOC_ID}/view`, (r) => {
    stats.viewUrlRequests += 1;
    return json(r, {
      url: `http://storage.test/doc.pdf?sig=${stats.viewUrlRequests}`,
      expires_in: 300,
      version_number: 1,
      size_bytes: pdf.length,
    });
  });
  // Object storage: honours Range like S3 and answers CORS.
  await page.route("http://storage.test/**", async (r) => {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length, ETag",
    };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    const range = /bytes=(\d+)-(\d+)/.exec(r.request().headers().range || "");
    if (!range) {
      return link(pdf.length, () => {
        stats.bytesServed += pdf.length;
        return r.fulfill({
          status: 200,
          body: pdf,
          headers: { ...cors, "Content-Type": "application/pdf" },
        });
      });
    }
    const start = Number(range[1]);
    const end = Math.min(Number(range[2]), pdf.length - 1);
    stats.rangeRequests += 1;
    return link(end - start + 1, () => {
      stats.bytesServed += end - start + 1;
      return r.fulfill({
        status: 206,
        body: pdf.subarray(start, end + 1),
        headers: {
          ...cors,
          "Content-Type": "application/pdf",
          "Accept-Ranges": "bytes",
          "Content-Range": `bytes ${start}-${end}/${pdf.length}`,
        },
      });
    });
  });
  return stats;
}
