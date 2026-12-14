import type { PDFDocumentProxy } from "pdfjs-dist";
import { useQueryClient } from "@tanstack/react-query";
import { FileWarning, RefreshCw, ShieldAlert, ShieldOff, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/feedback";
import { api, unwrap } from "@/lib/api";
import { ApiError, errorMessage } from "@/lib/problem";

import { AnnotationOps, useAnnotations } from "../annotations/api";
import { CommentsPanel } from "../annotations/CommentsPanel";
import { permissionsFor, useAnnotationEditor } from "../annotations/store";
import type { Annotation } from "../annotations/types";
import { useAuth } from "../auth/store";
import { useDocument } from "../documents/queries";
import { useDocumentRoom, type Room } from "../realtime/useDocumentRoom";
import { PROCESSING_STATUSES, type DocumentDetail } from "../documents/types";
import { OrganizeView } from "../pageops/OrganizeView";
import { usePageOpsUi } from "../pageops/store";
import { VersionsPanel } from "../pageops/VersionsPanel";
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

const NO_ANNOTATIONS: Annotation[] = [];

/** Binds the annotation editor to this document, its viewer's identity and permissions. */
function useAnnotationSession(doc: DocumentDetail | undefined) {
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const id = doc?.id;
  const role = doc?.my_permission;
  const ops = useMemo(
    () => (id && user ? new AnnotationOps(qc, id, { id: user.id, name: user.name }) : null),
    [qc, id, user],
  );
  useEffect(() => {
    useAnnotationEditor.getState().bind(ops, user?.id ?? null, permissionsFor(role ?? "viewer"));
    return () => useAnnotationEditor.getState().bind(null, null, permissionsFor("viewer"));
  }, [ops, user?.id, role]);
  const list = useAnnotations(id ?? "", doc?.status === "ready");
  return list.data ?? NO_ANNOTATIONS;
}

function Notice() {
  const notice = useAnnotationEditor((s) => s.notice);
  const say = useAnnotationEditor((s) => s.say);
  if (!notice) return null;
  return (
    <div
      role="status"
      className="bg-foreground text-background absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-md px-3 py-2 text-sm shadow-lg"
    >
      {notice}
      <button type="button" aria-label="Dismiss" onClick={() => say(null)}>
        <X className="size-4" />
      </button>
    </div>
  );
}

function RoomBanner({ room }: { room: Room }) {
  if (room.accessLost) {
    return (
      <div
        role="alert"
        className="bg-destructive/10 text-foreground flex items-center gap-2 border-b px-4 py-2 text-sm"
      >
        <ShieldOff className="size-4" aria-hidden />
        Your access to this document was removed. Live updates have stopped.
        <Button asChild size="sm" variant="outline" className="ml-auto">
          <Link to="/">Back to files</Link>
        </Button>
      </div>
    );
  }
  if (room.newerVersion) {
    return (
      <div
        role="status"
        className="bg-primary/10 text-foreground flex items-center gap-2 border-b px-4 py-2 text-sm"
      >
        <RefreshCw className="size-4" aria-hidden />A newer version of this document is available.
        <Button size="sm" className="ml-auto" onClick={room.reload}>
          Reload
        </Button>
      </div>
    );
  }
  return null;
}

/** `?thread=<id>` (links in mention emails and notifications) opens that conversation. */
function useThreadLink(ready: boolean) {
  const [params, setParams] = useSearchParams();
  const thread = params.get("thread");
  useEffect(() => {
    if (!thread || !ready) return;
    const editor = useAnnotationEditor.getState();
    editor.openComments(true);
    editor.focusThread(thread);
    setParams(
      (p) => {
        p.delete("thread");
        return p;
      },
      { replace: true },
    );
  }, [thread, ready, setParams]);
}

export function ViewerPage() {
  const { documentId = "" } = useParams();
  const doc = useDocument(documentId);
  const room = useDocumentRoom(doc.data?.id, doc.data !== undefined);
  useThreadLink(doc.data?.status === "ready");
  const { pdf, error, retry } = usePdf(doc.data);
  const thumbnailsOpen = useViewer((s) => s.thumbnailsOpen);
  const searchOpen = useViewer((s) => s.searchOpen);
  const commentsOpen = useAnnotationEditor((s) => s.commentsOpen);
  const group = useViewer((s) => s.group);
  const versionsOpen = usePageOpsUi((s) => s.versionsOpen);
  const reset = useViewer((s) => s.reset);
  const annotations = useAnnotationSession(doc.data);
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
  } else if (group === "organize") {
    body = <OrganizeView key={`${d.id}:${String(d.current_version?.version_number)}`} doc={d} />;
  } else {
    body = <DocumentCanvas pdf={pdf} pages={pages} annotations={annotations} documentId={d.id} />;
  }

  return (
    <div className="flex h-full flex-col">
      <TopBar doc={d} />
      <RoomBanner room={room} />
      <ContextToolbar pdf={pdf} documentId={d.id} fileName={d.name} />
      <div className="flex min-h-0 flex-1">
        <LeftRail />
        {thumbnailsOpen && d.status === "ready" ? <Thumbnails doc={d} /> : null}
        <main className="relative min-w-0 flex-1">
          {body}
          <Notice />
        </main>
        {searchOpen && pdf ? <SearchPanel /> : null}
        {commentsOpen && d.status === "ready" ? <CommentsPanel documentId={d.id} /> : null}
        {versionsOpen && d.status === "ready" ? <VersionsPanel doc={d} /> : null}
        <RightRail documentId={d.id} />
      </div>
    </div>
  );
}
