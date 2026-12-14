import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { useAnnotationEditor } from "../annotations/store";
import type { Annotation } from "../annotations/types";

import {
  anchoredScrollTop,
  computeLayout,
  fitPageZoom,
  fitWidthZoom,
  visibleRange,
  type Layout,
  type PageBox,
} from "./layout";
import { PageView } from "./PageView";
import type { SearchHit } from "./search";
import { useViewer } from "./store";
import { useDebouncedValue, useElementSize } from "./useElementSize";

interface Props {
  pdf: PDFDocumentProxy;
  pages: readonly PageBox[];
  annotations: readonly Annotation[];
  documentId: string;
}

const NO_HITS: readonly SearchHit[] = [];
const NO_ANNOTATIONS: readonly Annotation[] = [];

/** Continuous vertical scroll with virtualization (spec §12: render viewport ± 2). */
export function DocumentCanvas({ pdf, pages, annotations, documentId }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(scrollRef);
  const zoom = useViewer((s) => s.zoom);
  const zoomMode = useViewer((s) => s.zoomMode);
  const viewRotation = useViewer((s) => s.viewRotation);
  const tool = useViewer((s) => s.tool);
  const currentPage = useViewer((s) => s.currentPage);
  const scrollRequest = useViewer((s) => s.scrollRequest);
  const search = useViewer((s) => s.search);
  const setZoom = useViewer((s) => s.setZoom);
  const setCurrentPage = useViewer((s) => s.setCurrentPage);
  const [scrollTop, setScrollTop] = useState(0);
  const renderZoom = useDebouncedValue(zoom, 150);

  const boxes = useMemo(
    () => pages.map((p) => ({ ...p, rotation: p.rotation + viewRotation })),
    [pages, viewRotation],
  );
  const layout = useMemo(() => computeLayout(boxes, zoom), [boxes, zoom]);

  // Fit modes follow the container size and rotation.
  useEffect(() => {
    if (!width || !height) return;
    if (zoomMode === "fit-width") setZoom(fitWidthZoom(boxes, width - 16), "fit-width");
    if (zoomMode === "fit-page")
      setZoom(fitPageZoom(boxes[currentPage], width, height), "fit-page");
    // currentPage is deliberately not a dependency: scrolling must not re-fit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomMode, width, height, boxes, setZoom]);

  // Keep the point under the viewport centre stable when the zoom changes.
  const previous = useRef<Layout>(layout);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const before = previous.current;
    previous.current = layout;
    if (!el || before === layout || before.totalHeight === 0) return;
    const next = anchoredScrollTop(before, layout, el.scrollTop, el.clientHeight / 2);
    el.scrollTop = next;
    setScrollTop(next);
  }, [layout]);

  // Navigation requests (page input, thumbnails, search hits).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !scrollRequest) return;
    const slot = layout.slots[scrollRequest.page];
    if (!slot) return;
    const target =
      scrollRequest.offset !== undefined
        ? slot.top + scrollRequest.offset - el.clientHeight / 3
        : slot.top - 8;
    el.scrollTop = Math.max(0, target);
    setScrollTop(el.scrollTop);
    // Only react to new requests, not to layout changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest]);

  const range = visibleRange(layout.slots, scrollTop, height || 800);
  useEffect(() => {
    if (range) setCurrentPage(range.current);
  }, [range?.current, setCurrentPage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hand tool: drag to pan.
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [panning, setPanning] = useState(false);

  // Ctrl/⌘ + wheel zooms instead of the browser zooming the whole UI.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const s = useViewer.getState();
      s.setZoom(s.zoom * Math.exp(-e.deltaY * 0.002));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const hitsByPage = useMemo(() => {
    const map = new Map<number, SearchHit[]>();
    for (const h of search.hits) {
      const list = map.get(h.pageIndex) ?? [];
      list.push(h);
      map.set(h.pageIndex, list);
    }
    return map;
  }, [search.hits]);
  const activeHit = search.hits[search.active];

  const annotationsByPage = useMemo(() => {
    const map = new Map<number, Annotation[]>();
    for (const a of annotations) {
      const list = map.get(a.page_index) ?? [];
      list.push(a);
      map.set(a.page_index, list);
    }
    return map;
  }, [annotations]);

  const slots = range ? layout.slots.slice(range.renderFrom, range.renderTo + 1) : [];

  return (
    <div
      ref={scrollRef}
      className={cn(
        "bg-canvas relative h-full overflow-auto outline-none",
        tool === "hand" && (panning ? "cursor-grabbing select-none" : "cursor-grab"),
      )}
      tabIndex={0}
      aria-label="Document pages"
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      onPointerDown={(e) => {
        if (tool === "select" && !(e.target as Element).closest("[data-annotation-id]")) {
          useAnnotationEditor.getState().select(null);
        }
        if (tool !== "hand" || e.button !== 0) return;
        const el = e.currentTarget;
        drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
        el.setPointerCapture(e.pointerId);
        setPanning(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        e.currentTarget.scrollLeft = d.left - (e.clientX - d.x);
        e.currentTarget.scrollTop = d.top - (e.clientY - d.y);
      }}
      onPointerUp={() => {
        drag.current = null;
        setPanning(false);
      }}
    >
      <div
        className="relative mx-auto"
        style={{ height: layout.totalHeight, width: Math.max(layout.maxWidth + 48, width - 1) }}
      >
        {slots.map((slot) => (
          <PageView
            key={slot.index}
            documentId={documentId}
            pdf={pdf}
            slot={slot}
            zoom={zoom}
            renderZoom={renderZoom}
            viewRotation={viewRotation}
            tool={tool}
            hits={hitsByPage.get(slot.index) ?? NO_HITS}
            activeOrdinal={activeHit?.pageIndex === slot.index ? activeHit.ordinal : -1}
            annotations={annotationsByPage.get(slot.index) ?? NO_ANNOTATIONS}
            label={`Page ${slot.index + 1} of ${layout.slots.length}`}
          />
        ))}
      </div>
    </div>
  );
}
