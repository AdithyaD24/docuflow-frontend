import { CSS_UNITS } from "@/lib/pdfCoords";

import {
  anchoredScrollTop,
  computeLayout,
  fitPageZoom,
  fitWidthZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  nextZoom,
  PADDING,
  PAGE_GAP,
  slotAt,
  visibleRange,
  type PageBox,
} from "./layout";

const letter: PageBox = { widthPt: 612, heightPt: 792, rotation: 0 };
const pages = (n: number, p: PageBox = letter): PageBox[] => Array.from({ length: n }, () => p);
const H = 792 * CSS_UNITS; // letter height at 100 %

describe("computeLayout", () => {
  it("stacks pages with a gap and padding", () => {
    const l = computeLayout(pages(3), 1);
    expect(l.slots.map((s) => s.top)).toEqual([
      PADDING,
      PADDING + H + PAGE_GAP,
      PADDING + 2 * (H + PAGE_GAP),
    ]);
    expect(l.totalHeight).toBeCloseTo(2 * PADDING + 3 * H + 2 * PAGE_GAP);
  });

  it("uses rotated sizes", () => {
    const l = computeLayout([{ ...letter, rotation: 90 }], 1);
    expect(l.slots[0]?.width).toBeCloseTo(H);
  });

  it("is empty for no pages", () => {
    expect(computeLayout([], 1)).toEqual({ slots: [], totalHeight: 0, maxWidth: 0 });
  });

  it("lays out 500 pages quickly", () => {
    const t = performance.now();
    const l = computeLayout(pages(500), 1.25);
    expect(l.slots).toHaveLength(500);
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe("visibleRange", () => {
  const l = computeLayout(pages(100), 1);

  it("finds the visible pages and overscan at the top", () => {
    const r = visibleRange(l.slots, 0, 800);
    expect(r).toMatchObject({ first: 0, last: 0, renderFrom: 0, renderTo: 2, current: 0 });
  });

  it("finds pages in the middle of a long document", () => {
    const top = l.slots[50]?.top ?? 0;
    const r = visibleRange(l.slots, top + 10, 2 * H + 40);
    expect(r?.first).toBe(50);
    expect(r?.last).toBe(52);
    expect(r?.renderFrom).toBe(48);
    expect(r?.renderTo).toBe(54);
    expect(r?.current).toBe(51);
  });

  it("clamps at the end", () => {
    const r = visibleRange(l.slots, l.totalHeight - 400, 400);
    expect(r?.last).toBe(99);
    expect(r?.renderTo).toBe(99);
  });

  it("returns null for an empty document", () => {
    expect(visibleRange([], 0, 100)).toBeNull();
  });

  it("slotAt finds the page under a y position", () => {
    expect(slotAt(l.slots, 0)).toBe(0);
    expect(slotAt(l.slots, (l.slots[10]?.top ?? 0) + 5)).toBe(10);
  });
});

describe("zoom helpers", () => {
  it("fits the page width", () => {
    const z = fitWidthZoom(pages(2), 612 * CSS_UNITS + 2 * PADDING);
    expect(z).toBeCloseTo(1);
  });

  it("clamps fit zooms", () => {
    expect(fitWidthZoom(pages(1), 10)).toBe(MIN_ZOOM);
    expect(fitWidthZoom(pages(1), 100_000)).toBe(MAX_ZOOM);
    expect(fitPageZoom(undefined, 100, 100)).toBe(1);
  });

  it("fits a whole page", () => {
    const z = fitPageZoom(letter, 5000, H / 2 + 2 * PADDING);
    expect(z).toBeCloseTo(0.5);
  });

  it("steps through zoom presets", () => {
    expect(nextZoom(1, 1)).toBe(1.1);
    expect(nextZoom(1, -1)).toBe(0.9);
    expect(nextZoom(1.05, 1)).toBe(1.1);
    expect(nextZoom(4, 1)).toBe(MAX_ZOOM);
    expect(nextZoom(0.5, -1)).toBe(MIN_ZOOM);
  });

  it("keeps the anchor point when zooming", () => {
    const before = computeLayout(pages(10), 1);
    const after = computeLayout(pages(10), 2);
    const page5 = before.slots[5];
    if (!page5) throw new Error("missing slot");
    const scrollTop = page5.top + page5.height / 2 - 300; // page 5's middle at the anchor
    const next = anchoredScrollTop(before, after, scrollTop, 300);
    const p5 = after.slots[5];
    expect(next + 300).toBeCloseTo((p5?.top ?? 0) + (p5?.height ?? 0) / 2);
  });
});
