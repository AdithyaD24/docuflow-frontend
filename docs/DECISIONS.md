# Frontend decisions

ADR-style log for the SPA (backend decisions live in docuflow-backend `docs/DECISIONS.md`, D-xxx).

### F-001 Separate repository, OpenAPI as the contract

The spec sketches a monorepo. The project owner asked for separate backend and frontend repos.
The SPA uses the backend's OpenAPI: `openapi.json` is a committed snapshot and
`src/types/api.d.ts` is generated from it with openapi-typescript. `npm run api:pull` refreshes
both. Calls go through openapi-fetch, so paths, params and bodies are type-checked.

### F-002 Frontend parts of Phases 0–2 were built with Phase 3

The backend was built first (Phases 0–2). The SPA's shell, auth pages and library (upload, list,
folders, trash) were built at the start of Phase 3, because the viewer needs them to be reachable
and testable.

### F-003 Same-origin API, first-party cookies

The SPA calls `/api/...` on its own origin. Vite proxies it in dev, and nginx or CloudFront does
in production. The backend's refresh cookie (httpOnly, path `/api/v1/auth`) and its CSRF cookie
(readable, double-submit) are therefore first-party and `SameSite=Lax` holds. Setting
`VITE_API_ORIGIN` points the SPA at another origin, which also needs CORS with credentials on
the backend.

### F-004 Session handling

The access token is kept only in memory. On load the SPA calls `/auth/refresh`, but only if
the CSRF cookie exists, which is a cheap "had a session" signal. On a 401, one shared refresh
runs and each failed request is retried once; if the refresh fails the user is signed out.
Login, refresh and logout are never retried. Tokens in email links arrive in the URL fragment;
they are read, then stripped from the address bar and history.

### F-005 PDF loading over refreshing presigned URLs

PDF.js gets bytes through a custom `PDFDataRangeTransport`, backed by `RangeSource`. That
source requests the inline view URL (backend D-038), renews it shortly before its 5-minute
expiry, and renews once and retries when storage answers 403. Network errors and 5xx get
backoff retries. A failure after retries rejects the load, rather than PDF.js waiting forever.
Files of 2 MB or less are fetched in one request. Larger ones start with a 256 KB chunk, which
holds what page 1 needs, and continue in 256 KB ranges with `disableAutoFetch`.

### F-006 Uploads

Uploads use XHR, because fetch has no upload progress. A small file is one presigned PUT. A
large one is multipart: 4 parts in parallel, each retried with backoff on network errors and
5xx, and ETags read from the exposed header. Retrying a failed upload reuses the parts already
stored while the plan's URLs have more than a minute left; otherwise it starts a new upload.
The backend has no endpoint to re-presign parts yet. Completion sends an `Idempotency-Key`. Job
status is polled with backoff until WebSocket events arrive in Phase 5. Two files upload at
once.

### F-007 Our own viewer instead of pdf.js's `PDFViewer`

Page placeholders are laid out from the API's page sizes, so a 500-page document is
scrollable before PDF.js parses anything. Only viewport ± 2 pages are mounted. Rendered pages
are kept in an LRU of 12 canvases whose backing stores are freed on eviction. Zoom re-renders
after a 150 ms debounce while the old bitmap is CSS-scaled, and the point under the viewport
centre stays put.
Owning the page DOM gives Phase 4 a per-page SVG overlay, using the tested transforms in
`lib/pdfCoords.ts`, which reproduce `PageViewport`. The text layer uses pdf.js's `TextLayer`
with a trimmed copy of its CSS (the full viewer CSS is about 170 KB).
In-document search uses our own matcher over `getTextContent()`, because `PDFFindController`
is tied to `PDFViewer`. It is case- and width-insensitive and matches across runs, and it
returns hit rectangles in PDF points.

### F-008 Bundle splitting

The viewer route (which includes PDF.js) and the auth pages (which include zod and
react-hook-form) are lazy-loaded. The shell is about 180 KB gzipped, mostly react-dom and
react-router, so the chunk-size warning limit is raised to 700 KB. The pdf.js worker is a
separate file.

### F-009 Features from later phases are visible but disabled

The reference layout shows every tool group, Share, Comments and AI from the start. Features
from later phases render disabled, with a "coming soon" tooltip, and are enabled in their
phase. View rotation is view-only; persistent rotation is a page operation (Phase 6). Undo and
redo arrive with annotations.

### F-010 Measuring "first page < 2 s"

The viewer records the User Timing measure `viewer:time-to-first-page`, from route mount to
the first rendered canvas. The Playwright suite runs the production build against a fake API
and an object store that serves ranges. The store models latency, bandwidth and 6 connections
per host. The suite asserts page 1 under 2 s and before the whole file has arrived, scrolling
without long frames, virtualization, search and rotated pages. This testing found that PDF.js
reads every page dictionary before it resolves a document, which led to backend D-039 (object
streams instead of linearization): page 1 after 0.29 MB instead of 5.3 MB.

### F-011 Toolchain versions

React 19, pdf.js 6, Vite 8, Tailwind 4, zod 4 and ESLint 10 were the current releases. TypeScript
is pinned to 5.9 because typescript-eslint (<6.1) and openapi-typescript (^5) don't support
TypeScript 7 yet.

### F-012 Print and read aloud

Print fetches the inline PDF into a same-origin blob and prints it from a hidden iframe. The
CSP allows `frame-src blob:`. A cross-origin storage URL can't be printed from script. Read
aloud uses the browser's `speechSynthesis` on the current page's text.

### F-013 Content-Security-Policy (spec §11)

nginx sends `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'` (for the PDF.js wasm
image decoders), `worker-src 'self' blob:` and `connect-src`/`img-src` limited to self plus the
storage origin. It also sends `frame-ancestors 'none'`, `object-src 'none'` and nosniff.
`style-src` allows `'unsafe-inline'`, because the PDF.js text layer and Radix position elements
with inline styles. PDF.js runtime assets (CMaps, fonts, wasm, ICC) are served from `/pdfjs/`,
never from a CDN.

## Phase 4 — Annotations & comments

### F-014 One overlay per page, geometry only in PDF points

Each mounted page has an SVG annotation layer above the text layer, in the page's viewport
(CSS px). Shapes are stored in PDF points (backend D-041) and converted at draw time with the
same transform PDF.js uses (`src/lib/pdfCoords.ts`). Gestures are converted back the same way
(`features/annotations/geometry.ts`), so zoom and page rotation never reach stored data. Free
text is HTML, not SVG, so it can wrap. It is laid out in the page's unrotated frame and rotated
with the page, the way a PDF FreeText appearance would be. The E2E suite checks the
acceptance criterion directly: a rectangle drawn on a `/Rotate 90` page is stored with swapped
axes, scales with zoom, and returns to the same pixels after a reload.

### F-015 Text markup from the browser selection

Highlight, underline and strike-out use the native selection on the PDF.js text layer. The
range's client rects are converted to PDF rects and merged per line in PDF space, which stays
horizontal on rotated pages. Slivers and the text layer's end-of-content box are dropped.
Selections that span pages are ignored rather than guessed at.

### F-016 Optimistic writes, serialized per annotation

Creates use a client-generated UUID (backend D-042), so a shape appears at once and a retry
can't duplicate it. `AnnotationOps` updates the TanStack Query cache first and then sends the
request. Writes to one annotation are chained, so a move made while its create is still in
flight is sent afterwards with the right `If-Match` rev. Any failure refetches the list, so the
screen shows the server's truth, and appears as a dismissible notice.

### F-017 Undo/redo as server operations

History holds actions (create, delete, update with before/after snapshots), not document
states: undoing a create deletes, undoing a delete restores the same annotation (soft delete
on the server), and undoing an update patches back. History holds 100 entries, applies to this
session's own edits, and resets when the document changes. Comments are not part of undo;
they have their own delete.

### F-018 Mentions are typed as `@Name`, sent as tokens

The composer shows plain `@Name` and offers people from `GET /mentionable`. On send, each picked
person's `@Name` becomes `@[Name](user:<id>)` (backend D-044), longest names first, so neither
renames nor similar names confuse it. Comment bodies are rendered as text segments, never as
HTML.

### F-019 Tools follow the role

The Annotate group shows tools only to commenters and up. Deleting or moving other people's
annotations is offered to editors and owners, and redaction to editors. The server enforces the
same rules (backend D-040); the UI just doesn't offer what would be refused.
