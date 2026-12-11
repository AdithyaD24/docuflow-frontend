/**
 * Viewer timing (spec Phase 3 acceptance: first page < 2 s). Uses the User Timing API, so the
 * numbers show in DevTools' Performance panel and can be read by E2E tests.
 */
let opened = false;
let firstPageDone = false;

export function markOpened(): void {
  opened = true;
  firstPageDone = false;
  performance.clearMarks("viewer:open");
  performance.mark("viewer:open");
}

export function markFirstPage(): void {
  if (!opened || firstPageDone) return;
  firstPageDone = true;
  performance.mark("viewer:first-page");
  try {
    const m = performance.measure("viewer:time-to-first-page", "viewer:open", "viewer:first-page");
    if (import.meta.env.DEV) console.info(`[viewer] first page in ${Math.round(m.duration)} ms`);
  } catch {
    // marks were cleared by a navigation
  }
}
