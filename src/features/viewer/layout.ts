/**
 * Continuous-scroll layout and virtualization math (spec §12: render only viewport ± 2 pages).
 * Page sizes come from the API (`pages[]`), so all 500 placeholders are laid out before PDF.js
 * has parsed a single page.
 */
import { clamp } from "@/lib/utils";
import { displaySize } from "@/lib/pdfCoords";

export interface PageBox {
  widthPt: number;
  heightPt: number;
  rotation: number;
}

export interface PageSlot {
  index: number;
  top: number;
  width: number;
  height: number;
}

export interface Layout {
  slots: PageSlot[];
  totalHeight: number;
  maxWidth: number;
}

export const PAGE_GAP = 16;
export const PADDING = 24;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 4;
export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4] as const;

export function computeLayout(pages: readonly PageBox[], zoom: number): Layout {
  let top = PADDING;
  let maxWidth = 0;
  const slots = pages.map((p, index) => {
    const { width, height } = displaySize(p.widthPt, p.heightPt, p.rotation, zoom);
    const slot = { index, top, width, height };
    top += height + PAGE_GAP;
    maxWidth = Math.max(maxWidth, width);
    return slot;
  });
  const totalHeight = slots.length ? top - PAGE_GAP + PADDING : 0;
  return { slots, totalHeight, maxWidth };
}

/** First slot whose bottom edge is below `y` (binary search). */
export function slotAt(slots: readonly PageSlot[], y: number): number {
  let lo = 0;
  let hi = slots.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const s = slots[mid];
    if (s && s.top + s.height < y) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo);
}

export interface VisibleRange {
  /** First and last page intersecting the viewport. */
  first: number;
  last: number;
  /** Range to render: visible ± overscan, clamped. */
  renderFrom: number;
  renderTo: number;
  /** The page covering the viewport's centre: the "current page". */
  current: number;
}

export function visibleRange(
  slots: readonly PageSlot[],
  scrollTop: number,
  viewportHeight: number,
  overscan = 2,
): VisibleRange | null {
  if (!slots.length) return null;
  const last = slots.length - 1;
  const first = slotAt(slots, scrollTop);
  let end = first;
  while (end < last) {
    const next = slots[end + 1];
    if (!next || next.top > scrollTop + viewportHeight) break;
    end += 1;
  }
  const current = slotAt(slots, scrollTop + viewportHeight / 2);
  return {
    first,
    last: end,
    renderFrom: clamp(first - overscan, 0, last),
    renderTo: clamp(end + overscan, 0, last),
    current: clamp(current, first, end),
  };
}

/** Zoom that fits the widest page into `availableWidth` CSS px. */
export function fitWidthZoom(pages: readonly PageBox[], availableWidth: number): number {
  const base = computeLayout(pages, 1).maxWidth;
  if (!base) return 1;
  return clamp((availableWidth - 2 * PADDING) / base, MIN_ZOOM, MAX_ZOOM);
}

/** Zoom that fits a whole page (the current one) into the viewport. */
export function fitPageZoom(page: PageBox | undefined, width: number, height: number): number {
  if (!page) return 1;
  const s = displaySize(page.widthPt, page.heightPt, page.rotation, 1);
  return clamp(
    Math.min((width - 2 * PADDING) / s.width, (height - 2 * PADDING) / s.height),
    MIN_ZOOM,
    MAX_ZOOM,
  );
}

export function nextZoom(zoom: number, direction: 1 | -1): number {
  if (direction > 0) return ZOOM_STEPS.find((z) => z > zoom + 1e-3) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom - 1e-3) ?? MIN_ZOOM;
}

/**
 * The scroll position that keeps the same document point under the viewport anchor when the
 * zoom changes (so zooming doesn't jump to another page).
 */
export function anchoredScrollTop(
  before: Layout,
  after: Layout,
  scrollTop: number,
  anchorY: number,
): number {
  if (!before.slots.length || !after.slots.length) return 0;
  const y = scrollTop + anchorY;
  const i = slotAt(before.slots, y);
  const b = before.slots[i];
  const a = after.slots[i];
  if (!b || !a) return scrollTop;
  const fraction = b.height ? clamp((y - b.top) / b.height, 0, 1) : 0;
  return Math.max(0, a.top + fraction * a.height - anchorY);
}
