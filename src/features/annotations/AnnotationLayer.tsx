/**
 * One page's annotation overlay: draws annotations, turns gestures into PDF-space geometry,
 * and handles select/move, the eraser and text editing. Sits above the text layer.
 */
import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { pdfToViewportRect, type Point, type Rect, type ViewportGeometry } from "@/lib/pdfCoords";
import { cn } from "@/lib/utils";

import { useFillSign } from "../fillsign/store";
import { signatureSize } from "../fillsign/signature";
import { useViewer, type Tool } from "../viewer/store";
import { AnnotationShape } from "./AnnotationShape";
import {
  asBox,
  bounds,
  boxAt,
  dragToPdfRect,
  hitTest,
  pixelsPerPoint,
  selectionToPdfRects,
  simplifyPath,
  svgPath,
  toPdfPoint,
  translate,
  viewportDeltaToPdf,
} from "./geometry";
import { boxStyle, colorOf } from "./shapeStyle";
import { useAnnotationEditor } from "./store";
import {
  isMarkupTool,
  type Annotation,
  type AnnotationStyle,
  type AnnotationType,
  type Geometry,
} from "./types";

type Gesture =
  | { kind: "drag"; start: Point; end: Point }
  | { kind: "ink"; points: Point[] }
  | { kind: "move"; id: string; start: Point; end: Point }
  | { kind: "erase"; erased: Set<string> };

const NOTE_SIZE = 22; // pt
const MIN_DRAG_PX = 4;

interface Props {
  pageIndex: number;
  vp: ViewportGeometry;
  annotations: readonly Annotation[];
  tool: Tool;
}

function local(e: { clientX: number; clientY: number }, el: Element): Point {
  const box = el.getBoundingClientRect();
  return [e.clientX - box.left, e.clientY - box.top];
}

function newId(): string {
  return crypto.randomUUID();
}

function AnnotationLayerImpl({ pageIndex, vp, annotations, tool }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const selectedId = useAnnotationEditor((s) => s.selectedId);
  const editingId = useAnnotationEditor((s) => s.editingId);
  const ppp = pixelsPerPoint(vp);
  const drawing = !isMarkupTool(tool) && tool !== "select" && tool !== "hand";

  const ed = () => useAnnotationEditor.getState();
  const mayChange = (a: Annotation) => {
    const { can, me } = ed();
    if (!can.annotate) return false;
    if (a.type === "redaction" && !can.redact) return false;
    return a.author.id === me || can.editOthers;
  };

  const create = (type: AnnotationType, geometry: Geometry, content: string | null = null) => {
    const { ops, styles, push, attempt } = ed();
    if (!ops) return null;
    // Marking for redaction is an editor's call (the API enforces it too).
    if (type === "redaction" && !ed().can.redact) return null;
    if (type === "signature" && !ed().can.sign) return null;
    const id = newId();
    const style: AnnotationStyle = type in styles ? styles[type as keyof typeof styles] : {};
    push({ kind: "create", id });
    void attempt(() => ops.create({ id, page_index: pageIndex, type, geometry, style, content }));
    return id;
  };

  // Text markup: the browser selection on this page's text layer becomes one rect per line.
  useEffect(() => {
    const page = svgRef.current?.parentElement;
    if (!page || !isMarkupTool(tool)) return;
    const onUp = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!page.contains(range.commonAncestorContainer)) return;
      const box = page.getBoundingClientRect();
      const client: Rect[] = [...range.getClientRects()]
        .filter((r) => r.height < box.height * 0.25)
        .map((r) => [r.left - box.left, r.top - box.top, r.right - box.left, r.bottom - box.top]);
      const rects = selectionToPdfRects(client, vp);
      if (rects.length) create(tool, { rects });
      sel.removeAllRanges();
    };
    page.addEventListener("pointerup", onUp);
    return () => page.removeEventListener("pointerup", onUp);
    // `create` reads the store at call time; re-binding per render is unnecessary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, vp, pageIndex]);

  const erase = (at: Point, erased: Set<string>) => {
    const p = toPdfPoint(at, vp);
    const { ops, push, attempt } = ed();
    if (!ops) return;
    for (const a of annotations) {
      if (erased.has(a.id) || !mayChange(a)) continue;
      if (!hitTest(a.type, a.geometry, p, 6 / ppp, a.style.stroke_width ?? 1)) continue;
      erased.add(a.id);
      push({ kind: "delete", id: a.id });
      void attempt(() => ops.remove(a.id));
    }
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || !drawing || !ed().can.annotate) return;
    const svg = e.currentTarget;
    svg.setPointerCapture(e.pointerId);
    const at = local(e, svg);
    if (tool === "ink") setGesture({ kind: "ink", points: [at] });
    else if (tool === "eraser") {
      const erased = new Set<string>();
      erase(at, erased);
      setGesture({ kind: "erase", erased });
    } else setGesture({ kind: "drag", start: at, end: at });
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!gesture) return;
    const at = local(e, e.currentTarget);
    if (gesture.kind === "ink") setGesture({ kind: "ink", points: [...gesture.points, at] });
    else if (gesture.kind === "erase") erase(at, gesture.erased);
    else setGesture({ ...gesture, end: at });
  };

  const finish = () => {
    const g = gesture;
    setGesture(null);
    if (!g) return;
    if (g.kind === "move") {
      const [dx, dy] = [g.end[0] - g.start[0], g.end[1] - g.start[1]];
      const a = annotations.find((x) => x.id === g.id);
      if (!a || Math.hypot(dx, dy) < 2) return;
      const [px, py] = viewportDeltaToPdf(dx, dy, vp);
      const geometry = translate(a.type, a.geometry, px, py);
      const { ops, push, attempt } = ed();
      if (!ops) return;
      const before = { geometry: a.geometry, style: a.style, content: a.content };
      push({ kind: "update", id: a.id, before, after: { ...before, geometry } });
      void attempt(() => ops.update(a.id, { geometry }));
      return;
    }
    if (g.kind === "ink") {
      const points = simplifyPath(
        g.points.map((p) => toPdfPoint(p, vp)),
        0.4,
      );
      if (points.length) create("ink", { paths: [points] });
      return;
    }
    if (g.kind !== "drag") return;
    const far = Math.hypot(g.end[0] - g.start[0], g.end[1] - g.start[1]) >= MIN_DRAG_PX;
    switch (tool) {
      case "note": {
        const id = create("note", { rect: boxAt(g.start, NOTE_SIZE, NOTE_SIZE, vp) }, "");
        if (id) ed().edit(id);
        return;
      }
      case "freetext": {
        const rect = far ? dragToPdfRect(g.start, g.end, vp) : boxAt(g.start, 180, 28, vp);
        const id = create("freetext", { rect }, "");
        if (id) ed().edit(id);
        return;
      }
      case "signature": {
        const pending = useFillSign.getState().pending;
        if (!pending) return;
        const [w, h] = signatureSize(pending.aspectRatio);
        const rect = far ? dragToPdfRect(g.start, g.end, vp) : boxAt(g.start, w, h, vp);
        const geometry = pending.strokes
          ? { rect, strokes: pending.strokes.map((s) => s.map(([u, v]): Point => [u, v])) }
          : { rect };
        if (create("signature", geometry, pending.text)) {
          useViewer.getState().setTool("select");
        }
        return;
      }
      case "redact-area":
        if (far) create("redaction", { rects: [dragToPdfRect(g.start, g.end, vp)] });
        return;
      case "rectangle":
      case "ellipse":
        if (far) create(tool, { rect: dragToPdfRect(g.start, g.end, vp) });
        return;
      case "line":
      case "arrow":
        if (far) create(tool, { start: toPdfPoint(g.start, vp), end: toPdfPoint(g.end, vp) });
        return;
      default:
        return;
    }
  };

  const startMove = (e: ReactPointerEvent, a: Annotation) => {
    if (tool !== "select" || e.button !== 0) return;
    e.stopPropagation();
    ed().select(a.id);
    const svg = svgRef.current;
    if (!svg || !mayChange(a)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = local(e, svg);
    setGesture({ kind: "move", id: a.id, start: at, end: at });
  };

  const moving = gesture?.kind === "move" ? gesture : null;
  const offset = (id: string) =>
    moving?.id === id
      ? `translate(${String(moving.end[0] - moving.start[0])} ${String(moving.end[1] - moving.start[1])})`
      : undefined;

  const selected = annotations.find((a) => a.id === selectedId);
  const freeTexts = annotations.filter((a) => a.type === "freetext");
  const editingNote = annotations.find((a) => a.id === editingId && a.type === "note");

  return (
    <>
      <svg
        ref={svgRef}
        className={cn(
          "absolute inset-0 z-[4] size-full overflow-visible",
          drawing ? "cursor-crosshair touch-none" : "pointer-events-none",
          tool === "eraser" && "cursor-cell",
        )}
        viewBox={`0 0 ${String(vp.width)} ${String(vp.height)}`}
        aria-label={`Annotations on page ${String(pageIndex + 1)}`}
        role="group"
        data-annotation-layer={pageIndex}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={() => setGesture(null)}
      >
        {annotations.map((a) => {
          const [x0, y0, x1, y1] = pdfToViewportRect(bounds(a.type, a.geometry), vp);
          return (
            <g
              key={a.id}
              data-annotation-id={a.id}
              data-annotation-type={a.type}
              transform={offset(a.id)}
              opacity={a.pending ? 0.7 : 1}
            >
              <AnnotationShape a={a} vp={vp} />
              {tool === "select" ? (
                <rect
                  x={x0 - 3}
                  y={y0 - 3}
                  width={x1 - x0 + 6}
                  height={y1 - y0 + 6}
                  fill="transparent"
                  className="pointer-events-auto cursor-pointer"
                  onPointerDown={(e) => startMove(e, a)}
                  onPointerMove={(e) => {
                    const svg = svgRef.current;
                    if (moving?.id === a.id && svg) setGesture({ ...moving, end: local(e, svg) });
                  }}
                  onPointerUp={finish}
                  onDoubleClick={() => {
                    if ((a.type === "freetext" || a.type === "note") && mayChange(a))
                      ed().edit(a.id);
                  }}
                />
              ) : null}
            </g>
          );
        })}
        {selected ? <SelectionBox a={selected} vp={vp} transform={offset(selected.id)} /> : null}
        <GesturePreview gesture={gesture} tool={tool} />
      </svg>
      {freeTexts.map((a) => (
        <FreeTextBox key={a.id} a={a} vp={vp} editing={a.id === editingId} />
      ))}
      {editingNote ? <NoteEditor a={editingNote} vp={vp} /> : null}
    </>
  );
}

function SelectionBox({
  a,
  vp,
  transform,
}: {
  a: Annotation;
  vp: ViewportGeometry;
  transform: string | undefined;
}) {
  const [x0, y0, x1, y1] = pdfToViewportRect(bounds(a.type, a.geometry), vp);
  return (
    <rect
      x={x0 - 4}
      y={y0 - 4}
      width={x1 - x0 + 8}
      height={y1 - y0 + 8}
      transform={transform}
      fill="none"
      className="stroke-primary"
      strokeWidth={1.5}
      strokeDasharray="5 3"
      data-selected
    />
  );
}

function GesturePreview({ gesture, tool }: { gesture: Gesture | null; tool: Tool }) {
  const style = useAnnotationEditor((s) =>
    tool in s.styles ? s.styles[tool as keyof typeof s.styles] : undefined,
  );
  if (!gesture) return null;
  const color = style?.color ?? "#4dabf7";
  if (gesture.kind === "ink") {
    return (
      <path
        d={svgPath(gesture.points)}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }
  if (gesture.kind !== "drag") return null;
  const [a, b] = [gesture.start, gesture.end];
  if (tool === "line" || tool === "arrow") {
    return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth={2} />;
  }
  const [x, y, w, h] = [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.abs(b[0] - a[0]),
    Math.abs(b[1] - a[1]),
  ];
  return tool === "ellipse" ? (
    <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} fill="none" stroke={color} />
  ) : (
    <rect x={x} y={y} width={w} height={h} fill="none" stroke={color} strokeDasharray="4 3" />
  );
}

/** Saves edited text as one undoable update; an empty new box is removed. */
function useTextCommit(a: Annotation) {
  return (text: string) => {
    const { ops, push, attempt, edit } = useAnnotationEditor.getState();
    edit(null);
    if (!ops) return;
    const content = text.trim() ? text : null;
    if (!content && a.type === "freetext") {
      push({ kind: "delete", id: a.id }); // an empty text box is not worth keeping
      void attempt(() => ops.remove(a.id));
      return;
    }
    if (content === (a.content || null)) return;
    const before = { geometry: a.geometry, style: a.style, content: a.content };
    push({ kind: "update", id: a.id, before, after: { ...before, content } });
    void attempt(() => ops.update(a.id, { content }));
  };
}

function FreeTextBox({
  a,
  vp,
  editing,
}: {
  a: Annotation;
  vp: ViewportGeometry;
  editing: boolean;
}) {
  const commit = useTextCommit(a);
  const ppp = pixelsPerPoint(vp);
  const style: React.CSSProperties = {
    ...boxStyle(asBox(a.geometry).rect, vp),
    color: colorOf(a),
    fontSize: (a.style.font_size ?? 14) * ppp,
    lineHeight: 1.2,
    zIndex: 5,
  };
  if (editing) {
    return (
      <textarea
        aria-label="Text box content"
        autoFocus
        defaultValue={a.content ?? ""}
        style={style}
        className="ring-primary resize-none overflow-hidden bg-white/80 p-0.5 ring-2 outline-none"
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.blur();
          e.stopPropagation(); // typing must not trigger viewer shortcuts
        }}
      />
    );
  }
  return (
    <div
      style={style}
      className="pointer-events-none overflow-hidden p-0.5 break-words whitespace-pre-wrap"
      data-freetext={a.id}
    >
      {a.content}
    </div>
  );
}

function NoteEditor({ a, vp }: { a: Annotation; vp: ViewportGeometry }) {
  const commit = useTextCommit(a);
  const [, top, right] = pdfToViewportRect(asBox(a.geometry).rect, vp);
  return (
    <div
      className="bg-popover border-border absolute z-[6] w-60 rounded-md border p-2 shadow-lg"
      style={{ left: right + 6, top }}
    >
      <textarea
        aria-label="Note text"
        autoFocus
        rows={4}
        defaultValue={a.content ?? ""}
        className="bg-background w-full resize-none rounded p-1 text-sm outline-none"
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.blur();
          e.stopPropagation();
        }}
      />
    </div>
  );
}

export const AnnotationLayer = memo(AnnotationLayerImpl);
