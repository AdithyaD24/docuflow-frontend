import {
  applyTransform,
  CSS_UNITS,
  displaySize,
  inverseTransform,
  normalizeRotation,
  outputScale,
  pdfToViewportPoint,
  pdfToViewportRect,
  viewportToPdfPoint,
  viewportToPdfRect,
  viewportTransform,
  type Rect,
} from "./pdfCoords";

const LETTER: Rect = [0, 0, 612, 792];

function close(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i] ?? NaN, 6));
}

describe("viewportTransform (mirrors pdf.js PageViewport)", () => {
  it("rotation 0 flips y and keeps size", () => {
    const vp = viewportTransform({ viewBox: LETTER, scale: 1, rotation: 0 });
    close(vp.transform, [1, 0, 0, -1, 0, 792]);
    expect([vp.width, vp.height]).toEqual([612, 792]);
    close(pdfToViewportPoint([0, 0], vp), [0, 792]); // bottom-left → bottom-left on screen
    close(pdfToViewportPoint([0, 792], vp), [0, 0]); // top-left → origin
  });

  it("rotation 90 swaps width and height and maps PDF origin to the top-left", () => {
    const vp = viewportTransform({ viewBox: LETTER, scale: 1, rotation: 90 });
    close(vp.transform, [0, 1, 1, 0, 0, 0]);
    expect([vp.width, vp.height]).toEqual([792, 612]);
    close(pdfToViewportPoint([0, 0], vp), [0, 0]);
    close(pdfToViewportPoint([612, 792], vp), [792, 612]);
  });

  it("rotation 180 maps the PDF origin to the top-right", () => {
    const vp = viewportTransform({ viewBox: LETTER, scale: 1, rotation: 180 });
    close(vp.transform, [-1, 0, 0, 1, 612, 0]);
    close(pdfToViewportPoint([0, 0], vp), [612, 0]);
  });

  it("rotation 270 maps the PDF origin to the bottom-right", () => {
    const vp = viewportTransform({ viewBox: LETTER, scale: 1, rotation: 270 });
    close(vp.transform, [0, -1, -1, 0, 792, 612]);
    close(pdfToViewportPoint([0, 0], vp), [792, 612]);
  });

  it("handles a cropbox that does not start at the origin", () => {
    const vp = viewportTransform({ viewBox: [100, 50, 400, 450], scale: 2, rotation: 0 });
    expect([vp.width, vp.height]).toEqual([600, 800]);
    close(pdfToViewportPoint([100, 450], vp), [0, 0]);
    close(pdfToViewportPoint([400, 50], vp), [600, 800]);
  });

  it("scales with zoom", () => {
    const vp = viewportTransform({ viewBox: LETTER, scale: 2.5, rotation: 0 });
    close(pdfToViewportPoint([100, 692], vp), [250, 250]);
  });

  it.each([0, 90, 180, 270, -90, 450])("round-trips points at rotation %i", (rotation) => {
    const vp = viewportTransform({ viewBox: [10, 20, 600, 800], scale: 1.75, rotation });
    const p = [123.5, 456.25] as const;
    close(viewportToPdfPoint(pdfToViewportPoint(p, vp), vp), p);
  });

  it.each([0, 90, 180, 270])("rects stay normalized at rotation %i", (rotation) => {
    const vp = viewportTransform({ viewBox: LETTER, scale: 1.5, rotation });
    const r: Rect = [72, 100, 300, 140];
    const screen = pdfToViewportRect(r, vp);
    expect(screen[0]).toBeLessThanOrEqual(screen[2]);
    expect(screen[1]).toBeLessThanOrEqual(screen[3]);
    close(viewportToPdfRect(screen, vp), r);
  });
});

describe("matrix helpers", () => {
  it("inverts", () => {
    const m = [2, 0.5, -1, 3, 10, -4] as const;
    const inv = inverseTransform(m);
    close(applyTransform(applyTransform([3, 7], m), inv), [3, 7]);
  });

  it("rejects singular matrices", () => {
    expect(() => inverseTransform([0, 0, 0, 0, 1, 1])).toThrow();
  });

  it("normalizes rotation", () => {
    expect([0, 90, 180, 270, 360, -90, 450, 89].map(normalizeRotation)).toEqual([
      0, 90, 180, 270, 0, 270, 90, 90,
    ]);
  });
});

describe("displaySize and outputScale", () => {
  it("uses CSS units at 100 %", () => {
    expect(displaySize(612, 792, 0, 1)).toEqual({
      width: 612 * CSS_UNITS,
      height: 792 * CSS_UNITS,
    });
  });

  it("swaps dimensions for quarter turns", () => {
    const s = displaySize(612, 792, 90, 0.5);
    expect(s.width).toBeCloseTo(792 * 0.5 * CSS_UNITS);
    expect(s.height).toBeCloseTo(612 * 0.5 * CSS_UNITS);
  });

  it("uses the device pixel ratio when the canvas fits", () => {
    expect(outputScale(800, 1000, 2)).toBe(2);
    expect(outputScale(800, 1000, 0.5)).toBe(1);
  });

  it("caps the canvas area for huge zooms", () => {
    const s = outputScale(4000, 5000, 2, 16_000_000);
    expect(4000 * s * 5000 * s).toBeCloseTo(16_000_000, -2);
    expect(s).toBeLessThan(2);
  });
});
