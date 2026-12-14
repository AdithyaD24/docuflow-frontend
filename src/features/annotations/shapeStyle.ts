/** Colors and HTML placement shared by the annotation layer's components. */
import { pdfToViewportRect, type Rect, type ViewportGeometry } from "@/lib/pdfCoords";

import { pixelsPerPoint } from "./geometry";
import type { Annotation } from "./types";

const DEFAULT_COLOR: Partial<Record<Annotation["type"], string>> = {
  highlight: "#ffd400",
  note: "#ffd400",
  redaction: "#000000",
};

export function colorOf(a: Pick<Annotation, "type" | "style">): string {
  return a.style.color ?? DEFAULT_COLOR[a.type] ?? "#212529";
}

function vpRect(r: Rect, vp: ViewportGeometry) {
  const [x0, y0, x1, y1] = pdfToViewportRect(r, vp);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Page rotation (degrees clockwise on screen) from a viewport transform. */
export function rotationOf(vp: ViewportGeometry): number {
  const [a, b] = vp.transform;
  return (((Math.round((Math.atan2(b, a) * 180) / Math.PI / 90) * 90) % 360) + 360) % 360;
}

/** Placement for HTML laid out in the page's own (unrotated) frame. */
export function boxStyle(rect: Rect, vp: ViewportGeometry): React.CSSProperties {
  const ppp = pixelsPerPoint(vp);
  const { x, y, width, height } = vpRect(rect, vp);
  const rotation = rotationOf(vp);
  const [w, h] = [(rect[2] - rect[0]) * ppp, (rect[3] - rect[1]) * ppp];
  return {
    position: "absolute",
    left: x + width / 2,
    top: y + height / 2,
    width: Math.abs(w),
    height: Math.abs(h),
    transform: `translate(-50%, -50%) rotate(${String(rotation)}deg)`,
  };
}
