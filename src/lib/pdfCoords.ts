/**
 * PDF user space ↔ viewport (CSS pixel) conversions (spec §12).
 *
 * Annotations and search hits are stored in PDF points, the page's own coordinate system:
 * origin bottom-left, y up, unrotated. The screen uses CSS pixels: origin top-left, y down,
 * page rotation and zoom applied. This module reproduces PDF.js's `PageViewport` transform so
 * overlay geometry can be computed (and tested) without loading PDF.js.
 */

/** Affine matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = readonly [number, number, number, number, number, number];
export type Point = readonly [number, number];
/** [x0, y0, x1, y1]. */
export type Rect = readonly [number, number, number, number];

export type Rotation = 0 | 90 | 180 | 270;

/** 100 % zoom shows one PDF point as 96/72 CSS pixels, like other PDF viewers. */
export const CSS_UNITS = 96 / 72;

export interface ViewportParams {
  /** The page's view box (CropBox) in PDF points. */
  viewBox: Rect;
  /** Pixels per point (zoom × CSS_UNITS). */
  scale: number;
  /** Total rotation in degrees (page /Rotate plus any user rotation). */
  rotation: number;
}

export interface ViewportGeometry {
  transform: Matrix;
  width: number;
  height: number;
}

export function normalizeRotation(rotation: number): Rotation {
  const r = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  return r as Rotation;
}

/** Same matrix as pdf.js `new PageViewport({viewBox, scale, rotation})`. */
export function viewportTransform({ viewBox, scale, rotation }: ViewportParams): ViewportGeometry {
  const [x0, y0, x1, y1] = viewBox;
  const centerX = (x1 + x0) / 2;
  const centerY = (y1 + y0) / 2;
  let a: number;
  let b: number;
  let c: number;
  let d: number;
  switch (normalizeRotation(rotation)) {
    case 90:
      [a, b, c, d] = [0, 1, 1, 0];
      break;
    case 180:
      [a, b, c, d] = [-1, 0, 0, 1];
      break;
    case 270:
      [a, b, c, d] = [0, -1, -1, 0];
      break;
    default:
      [a, b, c, d] = [1, 0, 0, -1];
  }
  let offsetX: number;
  let offsetY: number;
  let width: number;
  let height: number;
  if (a === 0) {
    offsetX = Math.abs(centerY - y0) * scale;
    offsetY = Math.abs(centerX - x0) * scale;
    width = (y1 - y0) * scale;
    height = (x1 - x0) * scale;
  } else {
    offsetX = Math.abs(centerX - x0) * scale;
    offsetY = Math.abs(centerY - y0) * scale;
    width = (x1 - x0) * scale;
    height = (y1 - y0) * scale;
  }
  const transform: Matrix = [
    a * scale,
    b * scale,
    c * scale,
    d * scale,
    offsetX - a * scale * centerX - c * scale * centerY,
    offsetY - b * scale * centerX - d * scale * centerY,
  ];
  return { transform, width: Math.abs(width), height: Math.abs(height) };
}

export function applyTransform([x, y]: Point, m: Matrix): Point {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function inverseTransform(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2];
  if (det === 0) throw new Error("matrix is not invertible");
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[4] * m[3]) / det,
    (m[4] * m[1] - m[5] * m[0]) / det,
  ];
}

export function normalizeRect([x0, y0, x1, y1]: Rect): Rect {
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

/** PDF-space point → viewport CSS pixels. */
export function pdfToViewportPoint(p: Point, vp: ViewportGeometry): Point {
  return applyTransform(p, vp.transform);
}

/** Viewport CSS pixels → PDF-space point (e.g. a click on the overlay). */
export function viewportToPdfPoint(p: Point, vp: ViewportGeometry): Point {
  return applyTransform(p, inverseTransform(vp.transform));
}

/** PDF-space rect → normalized viewport rect (rotation can flip corners). */
export function pdfToViewportRect(r: Rect, vp: ViewportGeometry): Rect {
  const [ax, ay] = applyTransform([r[0], r[1]], vp.transform);
  const [bx, by] = applyTransform([r[2], r[3]], vp.transform);
  return normalizeRect([ax, ay, bx, by]);
}

export function viewportToPdfRect(r: Rect, vp: ViewportGeometry): Rect {
  const inv = inverseTransform(vp.transform);
  const [ax, ay] = applyTransform([r[0], r[1]], inv);
  const [bx, by] = applyTransform([r[2], r[3]], inv);
  return normalizeRect([ax, ay, bx, by]);
}

/** CSS size of a page at a zoom, given its unrotated size and rotation. */
export function displaySize(
  widthPt: number,
  heightPt: number,
  rotation: number,
  zoom: number,
): { width: number; height: number } {
  const quarter = normalizeRotation(rotation) % 180 !== 0;
  const w = (quarter ? heightPt : widthPt) * zoom * CSS_UNITS;
  const h = (quarter ? widthPt : heightPt) * zoom * CSS_UNITS;
  return { width: w, height: h };
}

/** Browsers cap canvas area; past this we lower the device-pixel scale rather than fail. */
export const MAX_CANVAS_PIXELS = 16_777_216;

/** Backing-store scale for a canvas of `cssWidth × cssHeight` on a `dpr` screen. */
export function outputScale(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  maxPixels: number = MAX_CANVAS_PIXELS,
): number {
  const wanted = Math.max(1, dpr);
  const area = cssWidth * cssHeight * wanted * wanted;
  if (area <= maxPixels || cssWidth <= 0 || cssHeight <= 0) return wanted;
  return Math.sqrt(maxPixels / (cssWidth * cssHeight));
}
