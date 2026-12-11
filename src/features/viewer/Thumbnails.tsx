import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

import { keys } from "../documents/queries";
import type { DocumentDetail } from "../documents/types";
import { useViewer } from "./store";

/** Thumbnail sidebar from server-rendered PNGs (made at ingest, Phase 2). */
export function Thumbnails({ doc }: { doc: DocumentDetail }) {
  const current = useViewer((s) => s.currentPage);
  const goToPage = useViewer((s) => s.goToPage);
  const viewRotation = useViewer((s) => s.viewRotation);
  const listRef = useRef<HTMLOListElement>(null);
  const qc = useQueryClient();
  const refreshed = useRef(0);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-thumb="${current}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [current]);

  // Thumbnail URLs are short-lived; when one fails, fetch fresh ones (at most every 30 s).
  const onError = () => {
    if (Date.now() - refreshed.current < 30_000) return;
    refreshed.current = Date.now();
    void qc.invalidateQueries({ queryKey: keys.document(doc.id) });
  };

  return (
    <nav
      aria-label="Page thumbnails"
      className="border-border bg-background w-44 shrink-0 overflow-y-auto border-r"
    >
      <ol ref={listRef} className="space-y-3 p-3">
        {doc.pages.map((p) => {
          const quarter = (p.rotation + viewRotation) % 180 !== 0;
          const ratio = quarter ? p.width_pt / p.height_pt : p.height_pt / p.width_pt;
          return (
            <li
              key={p.page_index}
              data-thumb={p.page_index}
              style={{
                contentVisibility: "auto",
                containIntrinsicSize: `auto ${Math.round(120 * ratio) + 24}px`,
              }}
            >
              <button
                type="button"
                onClick={() => goToPage(p.page_index)}
                aria-label={`Go to page ${p.page_index + 1}`}
                aria-current={current === p.page_index ? "page" : undefined}
                className="group w-full text-center"
              >
                <div
                  className={cn(
                    "ring-border mx-auto w-[120px] overflow-hidden rounded-sm bg-white ring-1 transition-shadow",
                    current === p.page_index
                      ? "ring-primary ring-2"
                      : "group-hover:ring-muted-foreground",
                  )}
                  style={{ height: Math.round(120 * ratio) }}
                >
                  {p.thumbnail_url ? (
                    <img
                      src={p.thumbnail_url}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      onError={onError}
                      className="size-full object-contain"
                      style={viewRotation ? { transform: `rotate(${viewRotation}deg)` } : undefined}
                    />
                  ) : null}
                </div>
                <span className="text-muted-foreground mt-1 block text-xs tabular-nums">
                  {p.page_index + 1}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
