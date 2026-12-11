import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect } from "react";

import { CSS_UNITS, pdfToViewportRect, viewportTransform } from "@/lib/pdfCoords";

import { findInPage, type SearchHit } from "./search";
import { useViewer } from "./store";
import { pageText } from "./textContent";

const PUBLISH_EVERY = 8;

/** Runs the in-document search whenever the query or options change. */
export function useDocumentSearch(pdf: PDFDocumentProxy | null): void {
  const query = useViewer((s) => s.search.query);
  const caseSensitive = useViewer((s) => s.search.caseSensitive);
  const wholeWord = useViewer((s) => s.search.wholeWord);

  useEffect(() => {
    const { patchSearch } = useViewer.getState();
    if (!pdf || !query.trim()) {
      patchSearch({ hits: [], active: -1, status: "idle", scanned: 0 });
      return;
    }
    let cancelled = false;
    const isCancelled = () => cancelled;
    const timer = setTimeout(() => {
      void (async () => {
        const hits: SearchHit[] = [];
        patchSearch({ hits: [], active: -1, status: "searching", scanned: 0 });
        for (let i = 0; i < pdf.numPages && !isCancelled(); i++) {
          try {
            const text = await pageText(pdf, i);
            hits.push(...findInPage(i, text.runs, query, { caseSensitive, wholeWord }));
          } catch {
            // A page that fails to parse simply has no hits.
          }
          if (isCancelled()) return;
          if ((i + 1) % PUBLISH_EVERY === 0 || i === pdf.numPages - 1) {
            const first = useViewer.getState().search.active < 0 && hits.length > 0;
            patchSearch({ hits: [...hits], scanned: i + 1, ...(first ? { active: 0 } : {}) });
          }
        }
        if (!isCancelled()) patchSearch({ status: "done" });
      })();
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pdf, query, caseSensitive, wholeWord]);

  // Scroll the active hit into view.
  const active = useViewer((s) => s.search.active);
  useEffect(() => {
    if (!pdf || active < 0) return;
    const hit = useViewer.getState().search.hits[active];
    const rect = hit?.rects[0];
    if (!hit || !rect) return;
    let stale = false;
    void pageText(pdf, hit.pageIndex).then((text) => {
      if (stale) return;
      const { zoom, viewRotation, goToPage } = useViewer.getState();
      const geometry = viewportTransform({
        viewBox: text.view,
        scale: zoom * CSS_UNITS,
        rotation: text.rotate + viewRotation,
      });
      goToPage(hit.pageIndex, pdfToViewportRect(rect, geometry)[1]);
    });
    return () => {
      stale = true;
    };
  }, [pdf, active]);
}
