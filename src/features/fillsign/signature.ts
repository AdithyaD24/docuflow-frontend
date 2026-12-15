/** Pure helpers for signatures: normalizing drawn strokes and mapping them onto a box. */
import type { Point, Rect } from "@/lib/pdfCoords";

/**
 * Fit raw pad strokes (CSS px) into the unit box with a small margin, keeping proportions.
 * Returns the strokes in 0..1 (v from the top) and the box's width / height ratio.
 */
export function normalizeStrokes(strokes: readonly (readonly Point[])[]): {
  strokes: Point[][];
  aspectRatio: number;
} {
  const points = strokes.flat();
  if (!points.length) return { strokes: [], aspectRatio: 3 };
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const pad = Math.max(maxX - minX, maxY - minY, 1) * 0.04;
  const w = maxX - minX + 2 * pad;
  const h = maxY - minY + 2 * pad;
  const round = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 10_000) / 10_000;
  return {
    strokes: strokes
      .filter((s) => s.length)
      .map((s) =>
        s.map(([x, y]): Point => [round((x - minX + pad) / w), round((y - minY + pad) / h)]),
      ),
    aspectRatio: Math.min(20, Math.max(0.5, w / h)),
  };
}

/** Unit strokes → PDF points inside `rect` (PDF y grows up, so v counts down from the top). */
export function strokesInRect(strokes: readonly (readonly Point[])[], rect: Rect): Point[][] {
  const [x0, y0, x1, y1] = rect;
  return strokes.map((s) => s.map(([u, v]): Point => [x0 + u * (x1 - x0), y1 - v * (y1 - y0)]));
}

/** Width and height in points for a signature box of `aspectRatio`, about `width` wide. */
export function signatureSize(aspectRatio: number, width = 160): [number, number] {
  const ratio = Math.min(20, Math.max(0.5, aspectRatio));
  return [width, Math.max(12, width / ratio)];
}
