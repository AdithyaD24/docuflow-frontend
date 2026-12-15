import { TextLayer, type PDFDocumentProxy, type PDFPageProxy } from "pdfjs-dist";
import { memo, useEffect, useMemo, useRef, useState } from "react";

import { LruCache } from "@/lib/lru";
import {
  CSS_UNITS,
  outputScale,
  pdfToViewportRect,
  viewportToPdfPoint,
  viewportTransform,
  type Rect,
} from "@/lib/pdfCoords";
import { cn } from "@/lib/utils";

import { FormLayer } from "../fillsign/FormLayer";
import { AnnotationLayer } from "../annotations/AnnotationLayer";
import { RemoteCursors } from "../realtime/RemoteCursors";
import { reportCursor } from "../realtime/useDocumentRoom";
import type { Annotation } from "../annotations/types";
import type { PageSlot } from "./layout";
import { markFirstPage } from "./metrics";
import type { SearchHit } from "./search";
import type { Tool } from "./store";

/** Rendered page bitmaps per document (spec §12: LRU cache; scrolling back is instant). */
const caches = new WeakMap<PDFDocumentProxy, LruCache<string, HTMLCanvasElement>>();
const CACHE_PAGES = 12;

function cacheFor(pdf: PDFDocumentProxy) {
  let c = caches.get(pdf);
  if (!c) {
    c = new LruCache(CACHE_PAGES, (canvas) => {
      canvas.width = 0; // release the backing store now rather than at GC
      canvas.height = 0;
    });
    caches.set(pdf, c);
  }
  return c;
}

interface Props {
  documentId: string;
  pdf: PDFDocumentProxy;
  slot: PageSlot;
  /** Zoom used for layout (immediate). */
  zoom: number;
  /** Zoom used for rasterizing (debounced while the user zooms). */
  renderZoom: number;
  /** View-only rotation added to the page's own /Rotate. */
  viewRotation: number;
  tool: Tool;
  hits: readonly SearchHit[];
  activeOrdinal: number;
  annotations: readonly Annotation[];
  label: string;
}

function PageViewImpl({
  documentId,
  pdf,
  slot,
  zoom,
  renderZoom,
  viewRotation,
  tool,
  hits,
  activeOrdinal,
  annotations,
  label,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [rendered, setRendered] = useState(false);
  const [error, setError] = useState(false);
  const pageNumber = slot.index + 1;

  useEffect(() => {
    let alive = true;
    pdf.getPage(pageNumber).then(
      (p) => alive && setPage(p),
      () => alive && setError(true),
    );
    return () => {
      alive = false;
    };
  }, [pdf, pageNumber]);

  // Raster layer.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!page || !canvas) return;
    const rotation = (page.rotate + viewRotation) % 360;
    const key = `${pageNumber}:${renderZoom.toFixed(3)}:${rotation}:${window.devicePixelRatio}`;
    const cache = cacheFor(pdf);
    const blit = (src: HTMLCanvasElement) => {
      canvas.width = src.width;
      canvas.height = src.height;
      canvas.getContext("2d")?.drawImage(src, 0, 0);
      setRendered(true);
      markFirstPage();
    };
    const cached = cache.get(key);
    if (cached) {
      blit(cached);
      return;
    }
    const viewport = page.getViewport({ scale: renderZoom * CSS_UNITS, rotation });
    const scale = outputScale(viewport.width, viewport.height, window.devicePixelRatio);
    const offscreen = document.createElement("canvas");
    offscreen.width = Math.floor(viewport.width * scale);
    offscreen.height = Math.floor(viewport.height * scale);
    const task = page.render({
      canvas: offscreen,
      viewport,
      ...(scale !== 1 ? { transform: [scale, 0, 0, scale, 0, 0] } : {}),
    });
    let alive = true;
    task.promise.then(
      () => {
        if (!alive) return;
        cache.set(key, offscreen);
        blit(offscreen);
      },
      (err: unknown) => {
        if (alive && (err as { name?: string }).name !== "RenderingCancelledException")
          setError(true);
      },
    );
    return () => {
      alive = false;
      task.cancel();
    };
  }, [pdf, page, pageNumber, renderZoom, viewRotation]);

  // Text layer (selection, spec §12). Re-laid out on zoom through --scale-factor, no re-render.
  useEffect(() => {
    const container = textRef.current;
    if (!page || !container) return;
    const viewport = page.getViewport({ scale: 1, rotation: (page.rotate + viewRotation) % 360 });
    container.replaceChildren();
    const layer = new TextLayer({
      textContentSource: page.streamTextContent(),
      container,
      viewport,
    });
    layer.render().catch(() => undefined);
    return () => layer.cancel();
  }, [page, viewRotation]);

  const rotation = page ? (page.rotate + viewRotation) % 360 : 0;
  const geometry = useMemo(
    () =>
      page
        ? viewportTransform({
            viewBox: page.view as unknown as Rect,
            scale: zoom * CSS_UNITS,
            rotation,
          })
        : null,
    [page, zoom, rotation],
  );

  return (
    <div
      className={cn(
        "pdf-page absolute left-1/2 -translate-x-1/2 bg-white shadow-md ring-1 ring-black/5",
        tool === "hand" && "tool-hand",
      )}
      style={
        {
          top: slot.top,
          width: slot.width,
          height: slot.height,
          "--scale-factor": zoom * CSS_UNITS,
        } as React.CSSProperties
      }
      role="region"
      aria-label={label}
      data-page={pageNumber}
      onPointerMove={(e) => {
        if (!geometry || e.pointerType === "touch") return;
        const box = e.currentTarget.getBoundingClientRect();
        const [x, y] = viewportToPdfPoint([e.clientX - box.left, e.clientY - box.top], geometry);
        reportCursor(slot.index, { x, y });
      }}
      onPointerLeave={() => reportCursor(slot.index, null)}
    >
      <canvas
        ref={canvasRef}
        className={cn("absolute inset-0 size-full", !rendered && "opacity-0")}
        aria-hidden
      />
      {!rendered && !error ? (
        <div className="bg-muted/60 absolute inset-0 animate-pulse" aria-hidden />
      ) : null}
      {error ? (
        <div className="text-muted-foreground absolute inset-0 flex items-center justify-center text-sm">
          Page {pageNumber} could not be rendered
        </div>
      ) : null}
      <div ref={textRef} className="textLayer" />
      {geometry && hits.length ? (
        <svg
          className="pointer-events-none absolute inset-0 z-[3] size-full"
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          aria-hidden
        >
          {hits.flatMap((hit) =>
            hit.rects.map((r, i) => {
              const [x0, y0, x1, y1] = pdfToViewportRect(r, geometry);
              return (
                <rect
                  key={`${hit.ordinal}-${i}`}
                  x={x0}
                  y={y0}
                  width={x1 - x0}
                  height={y1 - y0}
                  rx={2}
                  className={
                    hit.ordinal === activeOrdinal ? "fill-highlight-active" : "fill-highlight"
                  }
                />
              );
            }),
          )}
        </svg>
      ) : null}
      {geometry ? (
        <RemoteCursors documentId={documentId} pageIndex={slot.index} vp={geometry} />
      ) : null}
      {geometry ? <FormLayer documentId={documentId} pageIndex={slot.index} vp={geometry} /> : null}
      {geometry ? (
        <AnnotationLayer
          pageIndex={slot.index}
          vp={geometry}
          annotations={annotations}
          tool={tool}
        />
      ) : null}
    </div>
  );
}

export const PageView = memo(PageViewImpl);
