/** Draws one annotation in viewport (CSS px) space. Geometry stays in PDF points. */
import type { ReactNode } from "react";

import { pdfToViewportRect, type Point, type Rect, type ViewportGeometry } from "@/lib/pdfCoords";

import { colorOf } from "./shapeStyle";
import { strokesInRect } from "../fillsign/signature";
import {
  asBox,
  asInk,
  asLine,
  asRects,
  asSignature,
  pixelsPerPoint,
  svgPath,
  toViewport,
  toViewportPoints,
} from "./geometry";
import type { Annotation } from "./types";

function vpRect(r: Rect, vp: ViewportGeometry) {
  const [x0, y0, x1, y1] = pdfToViewportRect(r, vp);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function arrowHead(from: Point, to: Point, size: number): string {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const wing = (offset: number): Point => [
    to[0] - size * Math.cos(angle - offset),
    to[1] - size * Math.sin(angle - offset),
  ];
  const [a, b] = [wing(Math.PI / 7), wing(-Math.PI / 7)];
  return `${a[0]},${a[1]} ${to[0]},${to[1]} ${b[0]},${b[1]}`;
}

/** A horizontal stroke across a text rect at `at` (0 = bottom, 1 = top), in PDF space. */
function textLine(r: Rect, at: number, vp: ViewportGeometry, key: number, color: string) {
  const [x0, y0, x1, y1] = r;
  const y = y0 + (y1 - y0) * at;
  const [a, b] = toViewportPoints(
    [
      [x0, y],
      [x1, y],
    ],
    vp,
  );
  const width = Math.max(1, (y1 - y0) * 0.08 * pixelsPerPoint(vp));
  return (
    <line
      key={key}
      x1={a?.[0]}
      y1={a?.[1]}
      x2={b?.[0]}
      y2={b?.[1]}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
    />
  );
}

export function AnnotationShape({ a, vp }: { a: Annotation; vp: ViewportGeometry }): ReactNode {
  const color = colorOf(a);
  const ppp = pixelsPerPoint(vp);
  const stroke = Math.max(0.75, (a.style.stroke_width ?? 2) * ppp);
  const opacity = a.style.opacity ?? 1;

  switch (a.type) {
    case "highlight":
      return asRects(a.geometry).rects.map((r, i) => (
        <rect
          key={i}
          {...vpRect(r, vp)}
          fill={color}
          opacity={a.style.opacity ?? 0.4}
          style={{ mixBlendMode: "multiply" }}
        />
      ));
    case "underline":
      return asRects(a.geometry).rects.map((r, i) => textLine(r, 0.04, vp, i, color));
    case "strikeout":
      return asRects(a.geometry).rects.map((r, i) => textLine(r, 0.5, vp, i, color));
    case "redaction":
      return asRects(a.geometry).rects.map((r, i) => (
        <rect
          key={i}
          {...vpRect(r, vp)}
          fill="#000"
          fillOpacity={0.3}
          stroke="#e03131"
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />
      ));
    case "ink":
      return asInk(a.geometry).paths.map((path, i) => (
        <path
          key={i}
          d={svgPath(toViewportPoints(path, vp))}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeOpacity={opacity}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ));
    case "line":
    case "arrow": {
      const { start, end } = asLine(a.geometry);
      const [s, e] = [toViewport(start, vp), toViewport(end, vp)];
      return (
        <g stroke={color} strokeWidth={stroke} strokeOpacity={opacity} strokeLinecap="round">
          <line x1={s[0]} y1={s[1]} x2={e[0]} y2={e[1]} />
          {a.type === "arrow" ? (
            <polyline
              points={arrowHead(s, e, Math.max(8, stroke * 4))}
              fill="none"
              strokeLinejoin="round"
            />
          ) : null}
        </g>
      );
    }
    case "rectangle":
      return (
        <rect
          {...vpRect(asBox(a.geometry).rect, vp)}
          fill={a.style.fill_color ?? "none"}
          stroke={color}
          strokeWidth={stroke}
          strokeOpacity={opacity}
        />
      );
    case "ellipse": {
      const { x, y, width, height } = vpRect(asBox(a.geometry).rect, vp);
      return (
        <ellipse
          cx={x + width / 2}
          cy={y + height / 2}
          rx={width / 2}
          ry={height / 2}
          fill={a.style.fill_color ?? "none"}
          stroke={color}
          strokeWidth={stroke}
          strokeOpacity={opacity}
        />
      );
    }
    case "note": {
      const r = vpRect(asBox(a.geometry).rect, vp);
      const pad = r.width * 0.22;
      return (
        <g>
          <rect {...r} rx={r.width * 0.15} fill={color} stroke="#00000055" strokeWidth={1} />
          {[0.35, 0.55, 0.75].map((f) => (
            <line
              key={f}
              x1={r.x + pad}
              x2={r.x + r.width - pad}
              y1={r.y + r.height * f}
              y2={r.y + r.height * f}
              stroke="#00000088"
              strokeWidth={Math.max(1, r.height * 0.06)}
            />
          ))}
          {a.content ? <title>{a.content}</title> : null}
        </g>
      );
    }
    case "signature": {
      const g = asSignature(a.geometry);
      const r = vpRect(g.rect, vp);
      if (g.strokes?.length) {
        const width = Math.max(1, Math.min(3, (g.rect[3] - g.rect[1]) / 30) * ppp);
        return (
          <g data-signature="drawn">
            <rect {...r} fill="transparent" />
            {strokesInRect(g.strokes, g.rect).map((stroke, i) => (
              <path
                key={i}
                d={svgPath(toViewportPoints(stroke, vp))}
                fill="none"
                stroke={color}
                strokeWidth={width}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </g>
        );
      }
      return (
        <g data-signature="typed">
          <rect {...r} fill="transparent" />
          <text
            x={r.x + r.width / 2}
            y={r.y + r.height / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fill={color}
            fontFamily="'Segoe Script', 'Brush Script MT', 'Snell Roundhand', cursive"
            fontStyle="italic"
            fontSize={Math.max(
              8,
              Math.min(r.height * 0.6, r.width / Math.max(4, (a.content ?? "").length * 0.5)),
            )}
          >
            {a.content ?? "Signature"}
          </text>
        </g>
      );
    }
    case "stamp": {
      const r = vpRect(asBox(a.geometry).rect, vp);
      return (
        <g>
          <rect {...r} rx={4} fill="none" stroke={color} strokeWidth={2} />
          <text
            x={r.x + r.width / 2}
            y={r.y + r.height / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fill={color}
            fontSize={Math.min(r.height * 0.5, 14 * ppp)}
            fontWeight={700}
          >
            {a.content ?? a.style.icon ?? "Stamp"}
          </text>
        </g>
      );
    }
    case "freetext":
      return null; // HTML, see FreeTextBox (text must wrap and rotate with the page)
  }
}
