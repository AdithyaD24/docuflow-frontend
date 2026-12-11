import type { PDFDocumentProxy } from "pdfjs-dist";
import { FileWarning, ShieldAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/feedback";
import { api, unwrap } from "@/lib/api";
import { ApiError, errorMessage } from "@/lib/problem";

import { useDocument } from "../documents/queries";
import { PROCESSING_STATUSES, type DocumentDetail } from "../documents/types";
import { ContextToolbar } from "./ContextToolbar";
import { DocumentCanvas } from "./DocumentCanvas";
import type { PageBox } from "./layout";
import { markOpened } from "./metrics";
import { openDocument } from "./pdfDocument";
import { LeftRail, RightRail } from "./Rails";
import { SearchPanel } from "./SearchPanel";
import { useViewerShortcuts } from "./shortcuts";
import { useViewer } from "./store";
import { Thumbnails } from "./Thumbnails";
import { TopBar } from "./TopBar";
import { useDocumentSearch } from "./useDocumentSearch";

type Loaded = { key: string; pdf: PDFDocumentProxy | null; error: unknown };

/** Opens the current version with PDF.js; results are keyed so a new version starts clean. */
function usePdf(doc: DocumentDetail | undefined) {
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
    const provider = (signal?: AbortSignal) =>
      unwrap(
        api.GET("/api/v1/documents/{document_id}/view", {
          params: { path: { document_id: id } },
          ...(signal ? { signal } : {}),
        }),
      );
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
  }, [id, ready, key]);

  const current = loaded?.key === key ? loaded : null;
  return {
    pdf: current?.pdf ?? null,
    error: current?.error ?? null,
    retry: () => setAttempt((n) => n + 1),
  };
}

export function ViewerPage() {
  const { documentId = "" } = useParams();
  const doc = useDocument(documentId);
  const { pdf, error, retry } = usePdf(doc.data);
  const thumbnailsOpen = useViewer((s) => s.thumbnailsOpen);
  const searchOpen = useViewer((s) => s.searchOpen);
  const reset = useViewer((s) => s.reset);
  useViewerShortcuts();
  useDocumentSearch(pdf);

  useEffect(() => markOpened(), [documentId]);
  const pageCount = doc.data?.pages.length ?? 0;
  useEffect(() => reset(pageCount), [documentId, pageCount, reset]);

  useEffect(() => {
    if (doc.data) document.title = `${doc.data.name} · DocuFlow`;
    return () => {
      document.title = "DocuFlow";
    };
  }, [doc.data]);

  const pages: PageBox[] = useMemo(
    () =>
      (doc.data?.pages ?? []).map((p) => ({
        widthPt: p.width_pt,
        heightPt: p.height_pt,
        rotation: p.rotation,
      })),
    [doc.data?.pages],
  );

  if (doc.isPending) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Opening document" />
      </div>
    );
  }
  if (doc.isError) {
    const notFound = doc.error instanceof ApiError && doc.error.status === 404;
    return notFound ? (
      <EmptyState
        icon={<FileWarning />}
        title="Document not found"
        action={
          <Button asChild variant="outline">
            <Link to="/">Back to files</Link>
          </Button>
        }
      >
        It may have been deleted, or you don't have access to it.
      </EmptyState>
    ) : (
      <ErrorState message={errorMessage(doc.error)} onRetry={() => void doc.refetch()} />
    );
  }

  const d = doc.data;
  let body: React.ReactNode;
  if (d.status === "quarantined") {
    body = (
      <EmptyState icon={<ShieldAlert />} title="This file was quarantined">
        The malware scan flagged it, so it can't be opened.
      </EmptyState>
    );
  } else if (d.status === "failed") {
    body = (
      <ErrorState
        title="This PDF couldn't be processed"
        message="It may be damaged or password-protected."
      />
    );
  } else if (PROCESSING_STATUSES.includes(d.status)) {
    body = (
      <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-3 text-sm">
        <Spinner label="Processing" />
        Scanning and preparing your document…
      </div>
    );
  } else if (error) {
    body = (
      <ErrorState title="Couldn't load the PDF" message={errorMessage(error)} onRetry={retry} />
    );
  } else if (!pdf) {
    body = (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Loading pages" />
      </div>
    );
  } else {
    body = <DocumentCanvas pdf={pdf} pages={pages} />;
  }

  return (
    <div className="flex h-full flex-col">
      <TopBar doc={d} />
      <ContextToolbar pdf={pdf} />
      <div className="flex min-h-0 flex-1">
        <LeftRail />
        {thumbnailsOpen && d.status === "ready" ? <Thumbnails doc={d} /> : null}
        <main className="min-w-0 flex-1">{body}</main>
        {searchOpen && pdf ? <SearchPanel /> : null}
        <RightRail documentId={d.id} />
      </div>
    </div>
  );
}
