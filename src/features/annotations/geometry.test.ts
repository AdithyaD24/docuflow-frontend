import { describe, expect, it } from "vitest";

import { pdfToViewportRect, viewportTransform, type Rect } from "@/lib/pdfCoords";

import {
  boxAt,
  bounds,
  distanceToSegment,
  dragToPdfRect,
  hitTest,
  pixelsPerPoint,
  selectionToPdfRects,
  shapeOf,
  simplifyPath,
  svgPath,
  toPdfPoint,
  toViewport,
  toViewportPoints,
  translate,
  viewportDeltaToPdf,
} from "./geometry";

const LETTER: Rect = [0, 0, 612, 792];
const upright = viewportTransform({ viewBox: LETTER, scale: 2, rotation: 0 });
const rotated = viewportTransform({ viewBox: LETTER, scale: 2, rotation: 90 });

describe("shapes", () => {
  it("maps every type to one geometry shape", () => {
    expect(shapeOf("highlight")).toBe("rects");
    expect(shapeOf("redaction")).toBe("rects");
    expect(shapeOf("ink")).toBe("ink");
    expect(shapeOf("arrow")).toBe("line");
    expect(shapeOf("freetext")).toBe("box");
  });

  it("computes bounds and translations in PDF points", () => {
    expect(
      bounds("highlight", {
        rects: [
          [10, 10, 20, 20],
          [5, 0, 15, 8],
        ],
      }),
    ).toEqual([5, 0, 20, 20]);
    expect(
      bounds("ink", {
        paths: [
          [
            [1, 9],
            [4, 2],
          ],
          [[7, 5]],
        ],
      }),
    ).toEqual([1, 2, 7, 9]);
    expect(bounds("line", { start: [5, 5], end: [1, 9] })).toEqual([1, 5, 5, 9]);
    expect(bounds("note", { rect: [20, 20, 0, 0] })).toEqual([0, 0, 20, 20]);

    expect(translate("note", { rect: [0, 0, 10, 10] }, 5, -5)).toEqual({ rect: [5, -5, 15, 5] });
    expect(translate("underline", { rects: [[0, 0, 1, 1]] }, 1, 1)).toEqual({
      rects: [[1, 1, 2, 2]],
    });
    expect(translate("ink", { paths: [[[0, 0]]] }, 2, 3)).toEqual({ paths: [[[2, 3]]] });
    expect(translate("arrow", { start: [0, 0], end: [1, 1] }, 1, 0)).toEqual({
      start: [1, 0],
      end: [2, 1],
    });
  });
});

describe("screen gestures become rotation-independent PDF geometry", () => {
  it("drags on an upright page", () => {
    // y flips: screen top-left (20, 40) at scale 2 → PDF (10, 772).
    expect(dragToPdfRect([20, 40], [220, 140], upright)).toEqual([10, 722, 110, 772]);
  });

  it("drags on a page with /Rotate 90 (screen x follows PDF y)", () => {
    expect(dragToPdfRect([100, 50], [300, 150], rotated)).toEqual([25, 50, 75, 150]);
    // Drawing back at any zoom lands on the same screen pixels.
    const zoomed = viewportTransform({ viewBox: LETTER, scale: 3, rotation: 90 });
    expect(pdfToViewportRect([25, 50, 75, 150], zoomed)).toEqual([150, 75, 450, 225]);
  });

  it("converts screen deltas with rotation", () => {
    expect(viewportDeltaToPdf(10, 10, upright)).toEqual([5, -5]);
    const [dx, dy] = viewportDeltaToPdf(10, 0, rotated);
    expect([dx + 0, dy]).toEqual([0, 5]);
  });

  it("places fixed-size boxes with their visible top-left at the click", () => {
    expect(boxAt([20, 40], 20, 10, upright)).toEqual([10, 762, 30, 772]);
    expect(pixelsPerPoint(rotated)).toBeCloseTo(2);
  });

  it("round-trips points", () => {
    const p = toPdfPoint([33, 44], rotated);
    expect(toViewport(p, rotated)).toEqual([33, 44]);
    expect(toViewportPoints([p], rotated)).toEqual([[33, 44]]);
  });
});

describe("text selection", () => {
  it("merges the rects of one line and drops slivers", () => {
    const rects: Rect[] = [
      [20, 40, 120, 60], // two spans on line 1
      [118, 41, 200, 59],
      [20, 70, 90, 90], // line 2
      [5, 5, 5.5, 30], // sliver
    ];
    expect(selectionToPdfRects(rects, upright)).toEqual([
      [10, 762, 100, 772],
      [10, 747, 45, 757],
    ]);
  });

  it("keeps lines horizontal in PDF space on rotated pages", () => {
    // Text lines run down the screen on a /Rotate 90 page.
    const rects: Rect[] = [
      [100, 20, 120, 80],
      [101, 78, 119, 140],
    ];
    expect(selectionToPdfRects(rects, rotated)).toEqual([[10, 50, 70, 60]]);
  });
});

describe("hit testing", () => {
  it("finds markup, boxes, lines and ink", () => {
    expect(hitTest("highlight", { rects: [[0, 0, 10, 10]] }, [11, 5], 2)).toBe(true);
    expect(hitTest("highlight", { rects: [[0, 0, 10, 10]] }, [15, 5], 2)).toBe(false);
    expect(hitTest("rectangle", { rect: [0, 0, 10, 10] }, [5, 5], 0)).toBe(true);
    expect(hitTest("line", { start: [0, 0], end: [10, 0] }, [5, 1], 0, 2)).toBe(true);
    expect(hitTest("line", { start: [0, 0], end: [10, 0] }, [5, 3], 0, 2)).toBe(false);
    const ink = {
      paths: [
        [
          [0, 0],
          [10, 10],
        ],
        [[50, 50]],
      ] as [number, number][][],
    };
    expect(hitTest("ink", ink, [5, 6], 1)).toBe(true);
    expect(hitTest("ink", ink, [50, 51], 1)).toBe(true);
    expect(hitTest("ink", ink, [30, 0], 1)).toBe(false);
  });

  it("measures distance to segments, including degenerate ones", () => {
    expect(distanceToSegment([0, 5], [0, 0], [10, 0])).toBe(5);
    expect(distanceToSegment([-3, 4], [0, 0], [10, 0])).toBe(5);
    expect(distanceToSegment([3, 4], [0, 0], [0, 0])).toBe(5);
  });
});

describe("ink", () => {
  it("simplifies strokes without losing corners", () => {
    const line = Array.from({ length: 50 }, (_, i) => [i, 0] as [number, number]);
    expect(simplifyPath(line, 0.5)).toEqual([
      [0, 0],
      [49, 0],
    ]);
    const corner: [number, number][] = [
      [0, 0],
      [5, 0.1],
      [10, 0],
      [10, 5],
      [10, 10],
    ];
    expect(simplifyPath(corner, 0.5)).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
    expect(simplifyPath([[1, 1]], 1)).toEqual([[1, 1]]);
  });

  it("renders SVG paths", () => {
    expect(
      svgPath([
        [0, 0],
        [1.234, 5],
      ]),
    ).toBe("M0.00 0.00 L1.23 5.00");
  });
});
