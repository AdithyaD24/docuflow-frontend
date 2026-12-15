import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState } from "react";

import type { DocumentDetail } from "../documents/types";
import { openDocument } from "./pdfDocument";
import type { ViewSource } from "./rangeSource";

type Loaded = { key: string; pdf: PDFDocumentProxy | null; error: unknown };

/** Opens the current version with PDF.js; results are keyed so a new version starts clean. */
export function usePdf(
  doc: DocumentDetail | undefined,
  source: (documentId: string, signal?: AbortSignal) => Promise<ViewSource>,
) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const id = doc?.id;
  const ready = doc?.status === "ready";
  const version = doc?.current_version?.version_number;
  const key = `${id ?? ""}:${String(version)}:${attempt}`;

  useEffect(() => {
    if (!id || !ready) return;
    const controller = new AbortController();
    let destroy: (() => void) | null = null;
    // A function, not a property read: TS would otherwise keep a stale narrowing across await.
    const aborted = () => controller.signal.aborted;
    const provider = (signal?: AbortSignal) => source(id, signal);
    openDocument(provider, controller.signal)
      .then(async (opened) => {
        destroy = () => void opened.task.destroy();
        if (aborted()) return destroy();
        const pdf = await Promise.race([opened.task.promise, opened.failed]);
        if (!aborted()) setLoaded({ key, pdf, error: null });
      })
      .catch((error: unknown) => {
        if (!aborted()) setLoaded({ key, pdf: null, error });
      });
    return () => {
      controller.abort();
      destroy?.();
    };
    // `source` is a stable module-level or memoized function per caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ready, key]);

  const current = loaded?.key === key ? loaded : null;
  return {
    pdf: current?.pdf ?? null,
    error: current?.error ?? null,
    retry: () => setAttempt((n) => n + 1),
  };
}
