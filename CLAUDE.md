# DocuFlow Frontend — notes for Claude Code

**Read `docs/PROJECT_SPEC.md` first (§12 is the frontend).** Log judgment calls in
`docs/DECISIONS.md` (F-xxx). Build phases strictly in order (spec §16), together with the
backend repo (`docuflow-backend`), whose OpenAPI is the contract.

## Commands

- `npm run dev` (needs the backend on :8000), `npm run check` (what CI runs), `npm run e2e`
  (`PW_CHANNEL=chrome` locally), `npm run api:pull` after backend API changes.

## Rules

- TypeScript strict, no `any`; ESLint type-aware with zero warnings; Prettier formatting.
- API types come only from `src/types/api.d.ts` (generated). Call the API through `api` +
  `unwrap` in `src/lib/api.ts`; errors are `ApiError` (RFC 7807).
- The access token stays in memory (Zustand). Never write tokens to localStorage or URLs.
- File bytes go browser ↔ S3 through presigned URLs only; never proxy them through the API.
- Geometry is stored in PDF points; convert with `src/lib/pdfCoords.ts` (tested). Never
  compute overlay positions from CSS pixels.
- Feature folders (`src/features/<name>`); keep components small; server state in TanStack
  Query, editor/UI state in Zustand.
- Every interactive control has an accessible name; toolbar buttons use `IconButton`.
- Handle empty, loading and error states everywhere.
- CSP: no inline scripts, no third-party origins; PDF.js assets are served from `/pdfjs/`.
