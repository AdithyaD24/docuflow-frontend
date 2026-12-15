/**
 * Annotation geometry in PDF space (points, unrotated, origin bottom-left).
 *
 * Everything the overlay draws or the user does is converted here, so zoom and page rotation
 * never leak into stored data: screen gestures → `viewportToPdf*`, stored shapes →
 * `pdfToViewport*` at draw time.
 */
import {
  applyTransform,
  inverseTransform,
  normalizeRect,
  pdfToViewportPoint,
  viewportToPdfPoint,
  viewportToPdfRect,
  type Point,
  type Rect,
  type ViewportGeometry,
} from "@/lib/pdfCoords";

import type {
  AnnotationType,
  BoxGeometry,
  SignatureGeometry,
  Geometry,
  InkGeometry,
  LineGeometry,
  RectsGeometry,
} from "./types";

export type Shape = "rects" | "box" | "ink" | "line";

export function shapeOf(type: AnnotationType): Shape {
  switch (type) {
    case "highlight":
    case "underline":
    case "strikeout":
    case "redaction":
      return "rects";
    case "ink":
      return "ink";
    case "line":
    case "arrow":
      return "line";
    default:
      return "box";
  }
}

export function asRects(g: Geometry): RectsGeometry {
  return g as RectsGeometry;
}
export function asBox(g: Geometry): BoxGeometry {
  return g as BoxGeometry;
}
export function asSignature(g: Geometry): SignatureGeometry {
  return g as SignatureGeometry;
}
export function asInk(g: Geometry): InkGeometry {
  return g as InkGeometry;
}
export function asLine(g: Geometry): LineGeometry {
  return g as LineGeometry;
}

function boundsOfPoints(points: readonly Point[]): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** Bounding box in PDF points. */
export function bounds(type: AnnotationType, g: Geometry): Rect {
  switch (shapeOf(type)) {
    case "rects":
      return boundsOfPoints(asRects(g).rects.flatMap(([a, b, c, d]) => [[a, b] as Point, [c, d]]));
    case "ink":
      return boundsOfPoints(asInk(g).paths.flat());
    case "line": {
      const { start, end } = asLine(g);
      return boundsOfPoints([start, end]);
    }
    default:
      return normalizeRect(asBox(g).rect);
  }
}

/** Geometry moved by (dx, dy) PDF points. */
export function translate(type: AnnotationType, g: Geometry, dx: number, dy: number): Geometry {
  const p = ([x, y]: Point): Point => [x + dx, y + dy];
  const r = ([a, b, c, d]: Rect): Rect => [a + dx, b + dy, c + dx, d + dy];
  switch (shapeOf(type)) {
    case "rects":
      return { rects: asRects(g).rects.map(r) };
    case "ink":
      return { paths: asInk(g).paths.map((path) => path.map(p)) };
    case "line": {
      const { start, end } = asLine(g);
      return { start: p(start), end: p(end) };
    }
    default:
      // Keep everything but the rect (a signature's strokes are relative to it).
      return { ...g, rect: r(asBox(g).rect) };
  }
}

/** A screen-space drag (dx, dy CSS px) expressed in PDF points (rotation-aware). */
export function viewportDeltaToPdf(dx: number, dy: number, vp: ViewportGeometry): Point {
  const inv = inverseTransform(vp.transform);
  // Linear part only: deltas don't translate.
  return [inv[0] * dx + inv[2] * dy, inv[1] * dx + inv[3] * dy];
}

export function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inRect([x, y]: Point, [x0, y0, x1, y1]: Rect, pad: number): boolean {
  return x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad;
}

/** Whether a PDF point touches the annotation (eraser, click-to-select). */
export function hitTest(
  type: AnnotationType,
  g: Geometry,
  point: Point,
  tolerance: number,
  strokeWidth = 1,
): boolean {
  const reach = tolerance + strokeWidth / 2;
  switch (shapeOf(type)) {
    case "rects":
      return asRects(g).rects.some((r) => inRect(point, normalizeRect(r), tolerance));
    case "ink":
      return asInk(g).paths.some((path) => {
        const [first] = path;
        if (!first) return false;
        if (path.length === 1) return Math.hypot(point[0] - first[0], point[1] - first[1]) <= reach;
        return path.slice(1).some((b, i) => distanceToSegment(point, path[i] ?? b, b) <= reach);
      });
    case "line": {
      const { start, end } = asLine(g);
      return distanceToSegment(point, start, end) <= reach;
    }
    default:
      return inRect(point, normalizeRect(asBox(g).rect), tolerance);
  }
}

/** Ramer–Douglas–Peucker: fewer points, same stroke (within `epsilon`). */
export function simplifyPath(points: readonly Point[], epsilon: number): Point[] {
  const first = points[0];
  const last = points.at(-1);
  if (points.length < 3 || !first || !last) return [...points];
  let index = 0;
  let max = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i] ?? first, first, last);
    if (d > max) {
      max = d;
      index = i;
    }
  }
  if (max <= epsilon) return [first, last];
  const left = simplifyPath(points.slice(0, index + 1), epsilon);
  const right = simplifyPath(points.slice(index), epsilon);
  return [...left.slice(0, -1), ...right];
}

const round = (v: number) => Math.round(v * 100) / 100;
export const roundPoint = ([x, y]: Point): Point => [round(x), round(y)];
export const roundRect = (r: Rect): Rect => r.map(round) as unknown as Rect;

/**
 * Text selection → one PDF rect per line. `clientRects` are relative to the page element's
 * top-left corner, in CSS px. Rects on the same line are merged; slivers are dropped.
 */
export function selectionToPdfRects(clientRects: readonly Rect[], vp: ViewportGeometry): Rect[] {
  const pdf = clientRects
    .filter(([x0, y0, x1, y1]) => x1 - x0 >= 1 && y1 - y0 >= 1)
    .map((r) => viewportToPdfRect(r, vp))
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const lines: Rect[] = [];
  for (const r of pdf) {
    const line = lines.find((l) => {
      const overlap = Math.min(l[3], r[3]) - Math.max(l[1], r[1]);
      const minHeight = Math.min(l[3] - l[1], r[3] - r[1]);
      return overlap >= 0.6 * minHeight;
    });
    if (line) {
      const i = lines.indexOf(line);
      lines[i] = [
        Math.min(line[0], r[0]),
        Math.min(line[1], r[1]),
        Math.max(line[2], r[2]),
        Math.max(line[3], r[3]),
      ];
    } else {
      lines.push(r);
    }
  }
  return lines.map(roundRect);
}

/** A drag between two page-relative CSS points → a PDF rect. */
export function dragToPdfRect(a: Point, b: Point, vp: ViewportGeometry): Rect {
  return roundRect(viewportToPdfRect([a[0], a[1], b[0], b[1]], vp));
}

/** A rect of `w × h` points whose top-left (as seen on screen) is at a page-relative point. */
export function boxAt(at: Point, w: number, h: number, vp: ViewportGeometry): Rect {
  const scale = Math.hypot(vp.transform[0], vp.transform[1]);
  return dragToPdfRect(at, [at[0] + w * scale, at[1] + h * scale], vp);
}

export function toPdfPoint(p: Point, vp: ViewportGeometry): Point {
  return roundPoint(viewportToPdfPoint(p, vp));
}

export function toViewportPoints(points: readonly Point[], vp: ViewportGeometry): Point[] {
  return points.map((p) => pdfToViewportPoint(p, vp));
}

/** CSS px per PDF point for a viewport. */
export function pixelsPerPoint(vp: ViewportGeometry): number {
  return Math.hypot(vp.transform[0], vp.transform[1]);
}

export function svgPath(points: readonly Point[]): string {
  return points
    .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`)
    .join(" ");
}

/** Viewport point for a PDF point (re-export for components). */
export function toViewport(p: Point, vp: ViewportGeometry): Point {
  return applyTransform(p, vp.transform);
}
