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

## Phase 5 — Real-time collaboration & notifications

### F-020 One socket per tab, owned by a small framework-free client

`src/lib/realtime.ts` owns the WebSocket; React only subscribes. Every connection attempt
fetches a fresh one-time ticket (backend D-046), so a ticket is never reused and no token
appears in a URL. A ticket request that returns 401 means the session ended, and the client
stops. Any other failure is retried with exponential backoff (0.5 s × 2ⁿ, capped at 15 s) and
full jitter, so a gateway restart doesn't bring every tab back in the same second. The
browser's `online` event skips the wait. Rooms and job watches are reference counted, and are
rejoined after every reconnect.

### F-021 Missed events are refetched, not replayed

The cache is never trusted across a gap. After a (re)join, or a `resync` message from the
gateway, the viewer fetches `?since=<synced_at>` and merges by id and `rev` (`mergeAnnotations`):
newer revisions win, tombstones remove, and duplicates and our own echoes are no-ops. A pending
optimistic create is replaced by the server's copy. Threads and the document are simply
refetched, because they are small. The inbox refetches on reconnect. If the server goes quiet
for 2.5 heartbeats, the client treats the link as dead and reconnects without waiting for a
`close` event that a half-open TCP connection may never deliver.

### F-022 Presence and cursors

Presence is per connection: two tabs are two cursors but one avatar. Cursors travel in PDF
points with the page index (backend D-048) and are converted with the page's own viewport
transform. They land on the same word for everyone, whatever each person's zoom or rotation.
Updates are throttled to 20 Hz on the trailing edge, so the final position always arrives.
Clicking an avatar jumps to that person's page. Touch pointers don't broadcast a cursor.

### F-023 Notifications

The bell reads `GET /notifications`. Live `notification.new` events are prepended to the cached
inbox and shown as a toast with an "Open" action. Marking read is optimistic. Mention links go to
`/d/{id}?thread={thread}`, which opens the comments panel on that thread and then drops the
parameter from the URL. Polling every 2 minutes remains as a fallback.

### F-024 Upload progress over `job.watch`

While an upload is processing, the panel watches its job and shows the pushed percentage. A
`job.completed` or `job.failed` event wakes the status poll immediately. The poll stays as the
fallback, with its interval raised to at most 10 s.

### F-025 New versions are offered, not forced

`document.version_created` shows "A newer version of this document is available" with a Reload
button, instead of swapping the PDF under the reader (spec §9). If access is revoked mid-session
(`left` with reason `forbidden`), the viewer says so and stops showing live changes.

### F-026 Deployment

nginx proxies `location = /ws` to `REALTIME_UPSTREAM` with upgrade headers and a 75 s read
timeout, three heartbeats' worth. That location logs only the path, because the query string
holds the ticket. `connect-src 'self'` already covers same-origin `ws:`/`wss:`, so the CSP is
unchanged. In dev, Vite proxies `/ws` to `DEV_WS_PROXY_TARGET`. `VITE_WS_URL` can point at a
separate host.

## Phase 6 — Page operations & versions

### F-027 Jobs: push first, poll as truth

`waitForJob` subscribes with `job.watch` and listens for `job.*` events, but the result always
comes from `GET /jobs/{id}`. Events only wake the poller early. Polls back off from 0.7 s to
5 s. A lost event therefore delays a result by at most one poll and never loses it, and the same
code works when the socket is down. `useJobRunner` wraps it with one toast per job (progress,
then success or the server's error) and invalidates the document, annotation and version
caches the job touched.

### F-028 Our own new versions load at once

F-025 still applies to other people's changes: they get the "newer version" banner. A version
made by a job this tab started (`ownJobs`) reloads straight away, because the person just asked
for it. The organize grid is keyed by version number, so any new version resets its working
copy instead of applying stale page numbers.

### F-029 Organize grid

A working copy of tiles (`organize.ts`, pure and unit-tested) with reorder (dnd-kit sortable,
pointer and keyboard), rotation and delete toggles. Nothing is sent until **Apply**, which posts
the final page list as one `pages/organize` job (spec §12). The page grid uses the ingest
thumbnails rotated by CSS. Insert is disabled while there are unapplied changes, so page
numbers keep meaning the current version. Extract, split and merge never change this document
and are always available; they create new documents and open the first one.

### F-030 Idempotency keys from the client

Each user action gets a `crypto.randomUUID()` `Idempotency-Key`. Apply keeps its key until the
request settles, so a retried request (network blip, double submit) maps to the same job. The
next Apply gets a new key, and the server rejects reuse with a different body.

### F-031 Export and history

The ⋯ menu has _Download with annotations_ (native PDF annotations), _Download flattened_,
_Version history_ and _Compress_. "Edited … ago" also opens the history panel. Exports run as
jobs and then save the file through the job's short-lived download URL. The history panel lists
versions newest first, with download per version and restore for editors (restore creates a new
version server side).

### F-032 Share links keep the token out of URLs the server sees

The link is `/s#<token>`. A fragment never reaches a server or its access logs, and the page
sends the token only in the bodies of `POST /share/info` and `/share/open` (backend D-059). A
guest's short-lived share token lives in component state, not storage and not the URL, so a
reload asks for the link again. The project rule is that tokens never go in URLs. The link
itself is the exception, because a link has to be something people can send. The opaque token
can't be guessed, can be revoked, and can carry a password.

### F-033 Signed in vs guest on a share link

`/s` sits outside the auth guards and first tries the silent refresh.

- Signed in: opening the link grants its role server side, and the page sends the person to
  the normal viewer at `/d/:id`.
- Not signed in: a read-only `GuestViewer` reuses `DocumentCanvas`, with an editor bound to no
  ops and viewer permissions, and calls only `/share/session/*` with `X-Share-Token`.
- Links without a password open at once. Links with one ask first. Wrong passwords and 429s are
  explained.
- "Sign in" returns to the same `/s#…` link, so the person keeps access as a member.

### F-034 Redaction UI: marks are annotations, applying is a job

In the Security group, "Mark text" works like highlighting, and "Mark area" draws a box. Both
create `redaction` annotations, editors and owners only, which the backend also enforces. Marks
can be erased or undone like any annotation until **Apply redactions**, which runs the `redact`
job.

- The dialog spells out that removal is permanent.
- Owners get "Delete earlier versions too", on by default. Without it, the unredacted text stays
  in history.
- Editors can't purge history, because purging needs delete rights.

### F-035 Password-protected download

"Protect with password" asks for the password twice, 6–128 characters, and sends it once in the
export request. The backend keeps it only until the job runs (D-058), and the browser never
stores it. The result downloads like any export.

### F-036 Share dialog and activity

- **Who can share:** only owners can open the Share dialog. Others see a disabled button with
  the reason.
- **Invitations:** an invite to an unknown email shows as "Invitation pending" until that person
  verifies the address.
- **New links:** a link's URL is shown once, right after it's created, because the server keeps
  only a hash.
- **Link roles:** links grant viewer or commenter, never editor.
- **Revoking:** revoking a link also removes the people who joined through it, and the toast
  says so.
- **Activity panel:** editors and owners get the activity panel in the share menu. It turns
  audit actions into sentences and loads older entries on demand.

### F-037 Form inputs over the page, saved per field

`FormLayer` puts real HTML inputs over the page, so they're accessible and native. Each input
is positioned from the field's PDF rect with the annotation transform, so it follows zoom and
rotation.

- **Stacking:** the layer sits above the text layer (z 3) and below the annotation layer
  (z 4). Drawing tools still capture the pointer.
- **Saving:** checkboxes, radios and lists save at once. Text saves on blur or Enter. Each
  save is an optimistic `PUT …/form` for that one field, and a failure rolls the cache back.
- **Other people's changes:** a `form.updated` event from someone else refetches the form.
- **Permissions:** viewers and commenters see the values, disabled, which matches the API
  (`document.sign`).
- **Guests:** guests on a share link never call the form API.

### F-038 Signatures: draw or type once, place with a click

- **Saving:** the pad records pointer strokes, and `normalizeStrokes` fits them into the unit
  box with their aspect ratio. Typed names are previewed in a script font. Both are saved
  through `/signatures` for reuse.
- **Placing:** choosing a signature arms the `signature` tool. One click places a box about
  160 pt wide, and dragging sets its size instead. The tool then goes back to Select.
- **Geometry:** the annotation copies the strokes (backend D-064), and the strokes stay in
  place when the box is moved.
- **Images:** there's no image upload yet, for the security reasons in D-064.

### F-039 Global search in the library

The library search box now searches names (the list) and text. "Inside documents" shows page
hits from `/search`.

- **Snippets:** the API sends plain text plus highlight offsets, and `segments()` renders
  them as text and `<mark>`, never as HTML.
- **Opening a hit:** a hit links to `/d/:id?page=N&find=word`. The viewer jumps to that page,
  opens Find with the word, and highlights it. The parameters are then removed from the URL.
- **Scans:** after OCR, scanned documents are found the same way.

## F-040 — Form inputs show the user's choice immediately (Phase 8 fix)

- **Problem:** TanStack Query tells its observers about cache changes in a batch one tick
  later. In that gap React put a controlled checkbox or radio back to its old state, so a
  click could look like it did nothing. CI caught this as a flaky e2e test.
- **Fix:** `FormLayer` keeps a small local layer of values the user just chose, set inside
  the event handler. It is dropped as soon as the cache hands back a new snapshot.
- **Overlapping saves:** saves can overlap, for example Enter on a text field and then a
  checkbox click. Only the last save still in flight writes the server's snapshot into the
  cache, so an older response can't undo a newer change. Optimistic writes happen
  synchronously and never revert a fetch that is in flight.

## F-041 — Chat answers are read from a POST stream (Phase 9)

- **Why not `EventSource`:** the answer endpoint is a POST with a JSON body and needs the
  in-memory bearer token, and `EventSource` can only GET without headers. A token in the URL
  is not allowed (CLAUDE.md).
- **How:** `askQuestion` uses `authFetch`, reads the body through `TextDecoderStream`, and
  parses it with a small tested SSE parser (`sse.ts`). Pings are ignored.
- **When the stream drops:** the user gets an error and the question goes back in the box.
  The worker still stores the answer, so it shows up once the messages list is refetched.

## F-042 — Citations are buttons, never HTML (Phase 9)

- **Rendering:** answer text is rendered as React text. Citation markers go at the end of the
  character spans the backend sends. Each marker is a button labelled "Source N: page P".
- **Clicking a marker:** it opens Find with the first words of the cited snippet and scrolls
  to that page, so the reader can check the claim.

## F-043 — AI redaction suggestions only create marks (Phase 9)

- **What happens:** "Suggest redactions with AI" shows what the model found, with checkboxes.
  The chosen items become ordinary redaction annotations, which the user can review, move or
  delete.
- **What doesn't:** nothing is removed until the user runs "Apply redactions" (security over
  convenience; same as the backend's D-069).
- **Where it shows:** the button only appears when AI is enabled and is disabled for
  non-editors.

## F-044 — AI off is a first-class state (Phase 9)

- **How it's detected:** `GET /ai/status` decides.
- **When off:** the panel explains that AI is off, the Explore buttons are disabled, and the
  suggestion button is hidden. Nothing else changes.
- **Scans:** a scanned document points the user to Make searchable instead of failing.

## F-045 — Hosting on S3 + CloudFront, smoke-tested after each deploy (Phase 10)

- **Where it runs:** the SPA is a static build. In AWS it is served from a private S3 bucket
  through CloudFront, and `/api/*` and `/ws` go to the ALB on the same origin. Cookies stay
  first-party and the CSP stays `'self'`.
- **Headers:** the CloudFront response-headers policy carries the same CSP and security
  headers as `infra/nginx`. The only extra origin is the documents bucket, for presigned
  ranges.
- **Caching:** hashed assets are uploaded with a one-year immutable cache and `index.html`
  with `no-cache`. Old assets are deleted only after the smoke test passes, so tabs that are
  already open keep working during a rollout.
- **Smoke test:** `e2e-staging/smoke.spec.ts` is read-only. It checks that the login page
  loads with the CSP header and no console errors, that the API and `/health/ready` answer
  through the same origin, and that deep links fall back to the SPA.
- **Without AWS:** the workflow skips until the environment has `AWS_DEPLOY_ROLE_ARN`.

## F-046 — No browser-side Sentry (Phase 10)

- **Conflict:** the spec lists Sentry for frontend errors, but CLAUDE.md forbids third-party
  origins in the CSP, and Sentry's browser SDK posts to `*.ingest.sentry.io`. Security wins.
- **Instead:** frontend errors show in the UI's error states. API errors are already captured
  by the backend's Sentry with the `X-Request-ID` the UI displays.
- **Later:** a same-origin tunnel (`/api/v1/telemetry` forwarding to Sentry from the server)
  would add browser errors without loosening the CSP.

## F-047 — Docker: `.dockerignore` and a compose file for the production image

- **Smaller builds:** the image installs its own dependencies (`npm ci`). `.dockerignore`
  keeps `node_modules`, `dist`, coverage, test output and `.git` out of the build context.
  Builds are smaller and faster, and host-built native modules can't leak in.
- **Local compose file:** `docker-compose.yml` runs the production nginx image on port 8080
  against a backend on the host. The single-server deployment lives in the backend repository
  (`docker-compose.prod.yml`, backend D-076), which builds this Dockerfile from a sibling
  checkout.

## F-048: Deploy to the Oracle Cloud VM (backend D-077)

- `Deploy (Oracle)` builds the nginx image for ARM64 after CI passes on `main` and pushes it
  to GHCR. It then runs the backend repository's `scripts/deploy_server.sh frontend <image>`
  on the VM, which rolls back automatically if the site doesn't answer. Last, it runs the
  Playwright staging smoke test (`e2e-staging/`) against `APP_URL`.
- nginx now proxies `/health/` to the API, so readiness is visible on the public origin.
- The S3/CloudFront workflow (F-045) is renamed `Deploy (AWS)`; both skip until configured.
