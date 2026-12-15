# DocuFlow — Frontend

React SPA for **DocuFlow**, a web PDF collaboration platform. The API, realtime gateway and
workers live in the separate **[docuflow-backend](https://github.com/AdithyaD24/docuflow-backend)**
repository. Spec: [docs/PROJECT_SPEC.md](docs/PROJECT_SPEC.md) · Decisions: [docs/DECISIONS.md](docs/DECISIONS.md).

**Stack:** React 19 · TypeScript (strict) · Vite 8 · Tailwind CSS 4 · Radix primitives (shadcn-style
components) · lucide icons · TanStack Query · Zustand · React Router 7 · React Hook Form + Zod ·
PDF.js 6 · Vitest + Testing Library · Playwright

![The viewer with the AI assistant answering with page citations](docs/screenshots/ai.png)

| Library                                  | Viewer                                 | Fill & Sign                                     |
| ---------------------------------------- | -------------------------------------- | ----------------------------------------------- |
| ![Library](docs/screenshots/library.png) | ![Viewer](docs/screenshots/viewer.png) | ![Fill and sign](docs/screenshots/fillsign.png) |

Screenshots are taken from the mocked e2e backend: `SCREENSHOTS=1 npx playwright test screenshots`.
The architecture diagram and runbooks are in the
[backend README](https://github.com/AdithyaD24/docuflow-backend#architecture).

## Status

| Phase | Scope                                                                                                                                                                                                                                                                                                                                                                              | State                         |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 0–1   | App shell, routing, theming (light/dark/system); sign in/up, email verification, password reset, protected routes, silent refresh with CSRF                                                                                                                                                                                                                                        | ✅                            |
| 2     | Library: workspaces, folders, document list (infinite scroll, search by name, sort), drag-and-drop multi-file upload (presigned PUT/multipart, per-file progress, part retries, resume), rename, trash/restore, download, job status                                                                                                                                               | ✅                            |
| 3     | Viewer: PDF.js over range requests, virtualized continuous scroll (viewport ± 2), LRU bitmap cache, zoom 50–400 % / fit width / fit page, view rotation, thumbnails, page navigator, selectable text layer, in-document search (Ctrl+F), hand tool, read aloud, print, keyboard shortcuts, the reference layout (top bar, left rail, context toolbar, right rail)                  | ✅                            |
| 4     | Annotations: highlight/underline/strike-out from text selection, sticky notes, text boxes, ink, rectangle, ellipse, line, arrow, eraser, select/move/delete, colors and stroke widths, undo/redo, XFDF import/export; comment threads with @mentions, resolve/reopen; role-aware tools                                                                                             | ✅                            |
| 5     | Real-time: one WebSocket per tab (one-time tickets, backoff + jitter reconnect, heartbeat watchdog, `?since=` resync), live annotations and comments, presence avatars and live cursors, upload progress over `job.watch`, notification bell + toasts, deep links to threads                                                                                                       | ✅                            |
| 6     | Page operations: organize grid (drag to reorder, rotate, delete → one job), insert, extract, split, merge, compress; version history with restore; download with annotations (native or flattened); job toasts with live progress; idempotency keys                                                                                                                                | ✅                            |
| 7     | Sharing and security: share dialog (invite by email with roles, change/remove, pending invitations, share links with role/password/expiry, copy once, revoke), `/s#token` share page with password prompt and read-only guest viewer, Security tools (mark text or area for redaction, apply permanently with optional history purge, password-protected download), activity panel | ✅                            |
| 8     | Fill & sign: AcroForm inputs placed over the page from PDF points (text, multiline, checkbox, radio, list), saved per field with live updates; signature pad (draw or type, saved for reuse) and one-click placement; Make searchable (OCR) for scans; global search with page snippets that opens the page and highlights the word                                                | ✅                            |
| 9     | AI assistant: chat about the document with answers streamed over SSE and numbered citations that jump to the cited page; summary (short/detailed); field extraction; AI-suggested redactions turned into ordinary redaction marks; usage shown; everything hidden or explained when AI is off or the document is a scan                                                            | ✅                            |
| 10    | Production: S3 + CloudFront hosting with the same CSP as the nginx image (Terraform in docuflow-backend), deploy workflow (hashed assets cached for a year, `index.html` never cached, invalidation), Playwright smoke test against the deployed environment, README screenshots generated from the mocked e2e backend                                                             | ✅ (waits for an AWS account) |

**Phase 9 acceptance:** the backend's `tests/integration/test_ai_flow.py` checks that chat
cites the correct pages and that every AI endpoint answers 503 while the rest of the API works
when AI is off. `e2e/ai.spec.ts` covers the browser side: a streamed answer whose citation
opens page 2 with the passage found, summary and extraction jobs, suggested redactions becoming
marks, and the viewer working normally with AI turned off.

**Phase 8 acceptance:** "a scanned PDF becomes searchable" is checked end to end by the
backend's `tests/integration/test_fill_sign_flow.py`, which runs in CI with Tesseract. It uploads
a scan, OCR runs automatically, and `/search` then finds the word on page 1. The same file
checks that form values persist across versions and appear in the exported PDF, filled or
flattened. `e2e/fillsign.spec.ts` covers the browser side:

- form inputs sit at their PDF positions and save each value;
- viewers see a read-only form;
- a typed or drawn signature is saved and placed with a click;
- Make searchable runs the OCR job;
- a global search hit opens the right page with the word highlighted.

**Phase 7 acceptance:** `e2e/annotations.spec.ts` checks that a viewer sees no annotation tools,
and `e2e/sharing.spec.ts` checks that a viewer can't mark redactions or share. The backend's
`tests/integration/test_sharing_flow.py` checks the API side: a viewer gets 403 on annotate. Its
redaction test applies a mark and then searches every decompressed stream of the result. The
redacted text is gone, and with history purge so is version 1. The sharing e2e test also marks an
area and applies it as one job, runs a protected download, and drives the share dialog. A guest
opens a password link in it, and the test asserts the token travels only in request bodies,
never in a URL.

**Phase 6 acceptance:** `e2e/pageops.spec.ts` deletes and rotates pages in the organize grid and
checks that Apply posts one organize request with an idempotency key. It also runs _Download
with annotations_ through to a saved file, and restores an old version from the history panel.
The backend's `tests/integration/test_page_ops_flow.py` checks that the same merge with the same
key creates one job, and that the exported PDF carries native Highlight/Ink annotations with
authors and comments.

**Phase 3 acceptance:** a 500-page, 5.3 MB PDF shows its first page in **~0.5 s** after loading
**0.29 MB**, measured by the Playwright suite against the production build. That run models 20 MB/s
storage with 40 ms latency and 6 connections. Scrolling 60 frames through it had **0** frames over
100 ms. See `e2e/viewer.spec.ts` and backend DECISIONS D-039.

**Phase 4 acceptance:** `e2e/annotations.spec.ts` draws a rectangle on a `/Rotate 90` page and
checks three things. It is stored in unrotated PDF points. After zooming in, it sits at the same
place on the page, scaled with it. After a reload, it comes back at the same pixels. Text
highlights are checked against the fixture text's known position, and undo/redo against the
server calls they make.

**Phase 5 acceptance:** `e2e/realtime.spec.ts` opens the document in two browser contexts that
share one mocked API and gateway. A highlight made by one person appears on the other's screen
within 500 ms, both ways. When the gateway drops, the other client shows "Reconnecting…".
While it is offline, a highlight is deleted and a rectangle added; on reconnect the client
picks up both through `?since=`, without a reload. Live cursors land at the same spot on the
page, and avatars update when someone leaves. The backend's `tests/integration/test_realtime_flow.py`
checks the same 500 ms budget end to end against Postgres, Redis and a real gateway.

## Run it

```bash
# 1. Backend stack (Postgres, Redis, object storage, ClamAV, API, workers) — in docuflow-backend:
make dev

# 2. Frontend
cp .env.example .env.local      # optional; defaults work with the backend on :8000
npm ci
npm run dev                     # http://localhost:5173 — /api is proxied to the backend
```

The SPA calls `/api` on its own origin, so the refresh and CSRF cookies are first-party. In
development Vite proxies it, and in production nginx (or CloudFront) does.

## Scripts

| Command            | What it does                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`      | Vite dev server with the API proxy                                                                                            |
| `npm run check`    | ESLint (type-aware, zero warnings) + Prettier + `tsc` + Vitest: what CI runs                                                  |
| `npm run coverage` | Unit tests with coverage thresholds on the core modules                                                                       |
| `npm run e2e`      | Playwright viewer suite (builds, then serves `vite preview`). Locally: `PW_CHANNEL=chrome npm run e2e` uses the system Chrome |
| `npm run api:pull` | Fetch the backend's OpenAPI (`API_URL`, default `http://localhost:8000`) and regenerate `src/types/api.d.ts`                  |
| `npm run build`    | Production build into `dist/` (copies the PDF.js runtime assets to `public/pdfjs`)                                            |

**Docker:**

- **Try the production image locally:** `docker compose up --build` serves the nginx image on
  http://localhost:8080. It proxies `/api` and `/ws` to a backend on ports 8000 and 8001; see
  the comments in `docker-compose.yml` for the backend's CORS settings.
- **Full single-server deployment** (backend, this image and HTTPS): use
  `docker-compose.prod.yml` in docuflow-backend.
- **Free hosting with CI/CD** (Oracle Cloud Always Free): `Deploy (Oracle)` ships every green
  push to `main`; setup is in docuflow-backend `docs/runbooks/oracle.md`.

## Layout

```
src/
  app/            router, providers, auth guards, preferences (theme, workspace)
  components/ui/  shadcn-style primitives (button, input, dialog, dropdown, tooltip, states)
  features/
    auth/         pages, zod schemas, session (login/logout/refresh), auth store
    documents/    queries & mutations, upload engine + queue store, types
    dashboard/    library page, document rows, upload panel
    viewer/       ViewerPage, DocumentCanvas (virtualization), PageView (canvas + text layer
                  + overlay), layout math, range source, search, thumbnails, toolbars, shortcuts
  lib/            api client, pdfCoords (PDF ↔ screen transforms), LRU, problem+json, format
  types/api.d.ts  generated from the backend OpenAPI (do not edit)
e2e/              Playwright viewer suite with a fake API and range-serving object store
infra/            frontend Dockerfile, nginx config (CSP, SPA fallback, /api proxy)
```

## Docker

```bash
docker build -f infra/docker/frontend.Dockerfile -t docuflow-frontend .
docker run -p 8080:8080 -e API_UPSTREAM=http://host.docker.internal:8000 \
  -e REALTIME_UPSTREAM=http://host.docker.internal:8001 \
  -e S3_ORIGIN=http://localhost:9000 docuflow-frontend
```

`S3_ORIGIN` goes into the Content-Security-Policy (`connect-src`, `img-src`), so the browser can
fetch presigned PDFs and thumbnails directly from storage.
