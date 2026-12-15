import type { Point, Rect } from "@/lib/pdfCoords";
import type { components } from "@/types/api";

type S = components["schemas"];
export type AnnotationOut = S["AnnotationOut"];
export type AnnotationType = AnnotationOut["type"];
export type ThreadOut = S["ThreadOut"];
export type CommentOut = S["CommentOut"];
export type Mentionable = S["MentionableOut"];
export type AnnotationStyle = S["AnnotationStyle"];

/** Geometry shapes (backend D-041): PDF points, unrotated, origin bottom-left. */
export interface RectsGeometry {
  rects: Rect[];
}
export interface BoxGeometry {
  rect: Rect;
}
/** A placed signature: drawn strokes in 0..1 of the rect (v from the top), or typed text. */
export interface SignatureGeometry extends BoxGeometry {
  strokes?: Point[][];
}
export interface InkGeometry {
  paths: Point[][];
}
export interface LineGeometry {
  start: Point;
  end: Point;
}
export type Geometry = RectsGeometry | BoxGeometry | SignatureGeometry | InkGeometry | LineGeometry;

/** An annotation as the viewer uses it (geometry typed, optimistic flag). */
export interface Annotation extends Omit<AnnotationOut, "geometry" | "style"> {
  geometry: Geometry;
  style: AnnotationStyle;
  /** True until the server has confirmed the create. */
  pending?: boolean;
}

export const TEXT_MARKUP = ["highlight", "underline", "strikeout", "redaction"] as const;
export type MarkupType = (typeof TEXT_MARKUP)[number];

export type DrawingTool =
  | "highlight"
  | "underline"
  | "strikeout"
  | "note"
  | "freetext"
  | "ink"
  | "rectangle"
  | "ellipse"
  | "line"
  | "arrow"
  | "eraser"
  | "redaction"
  | "redact-area"
  | "signature";

export function isMarkupTool(tool: string): tool is MarkupType {
  return (TEXT_MARKUP as readonly string[]).includes(tool);
}
