import { useQueryClient } from "@tanstack/react-query";
import { FileWarning, RefreshCw, ShieldAlert, ShieldOff, X } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/feedback";
import { api, unwrap } from "@/lib/api";
import { ApiError, errorMessage } from "@/lib/problem";

import { AnnotationOps, useAnnotations } from "../annotations/api";
import { AiPanel } from "../ai/AiPanel";
import { useAiPanel } from "../ai/store";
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
import { ActivityPanel } from "../sharing/ActivityPanel";
import { fillSignKeys } from "../fillsign/api";
import { SignatureDialog } from "../fillsign/SignatureDialog";
import { useRealtimeEvent } from "../realtime/hooks";
import { useActivityUi } from "../sharing/store";
import { ContextToolbar } from "./ContextToolbar";
import { DocumentCanvas } from "./DocumentCanvas";
import type { PageBox } from "./layout";
import { markOpened } from "./metrics";
import { LeftRail, RightRail } from "./Rails";
import { SearchPanel } from "./SearchPanel";
import { useViewerShortcuts } from "./shortcuts";
import { useViewer } from "./store";
import { Thumbnails } from "./Thumbnails";
import { TopBar } from "./TopBar";
import { useDocumentSearch } from "./useDocumentSearch";
import { usePdf } from "./usePdf";

const viewSource = (id: string, signal?: AbortSignal) =>
  unwrap(
    api.GET("/api/v1/documents/{document_id}/view", {
      params: { path: { document_id: id } },
      ...(signal ? { signal } : {}),
    }),
  );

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

/** Someone saved form values: refetch (our own saves are already in the cache). */
function useFormEvents(documentId: string) {
  const qc = useQueryClient();
  const me = useAuth((s) => s.user?.id);
  useRealtimeEvent(["form.updated"], (msg) => {
    if (msg.data.document_id !== documentId || msg.data.by === me) return;
    void qc.invalidateQueries({ queryKey: fillSignKeys.form(documentId) });
  });
}

/** `?page=3&find=word` (links from global search): jump there and highlight the word. */
function usePageLink(ready: boolean) {
  const [params, setParams] = useSearchParams();
  const page = Number.parseInt(params.get("page") ?? "", 10);
  const find = params.get("find");
  useEffect(() => {
    if (!ready || (!Number.isFinite(page) && !find)) return;
    const viewer = useViewer.getState();
    if (find) {
      viewer.setSearchOpen(true);
      viewer.patchSearch({ query: find });
    }
    if (Number.isFinite(page)) viewer.goToPage(page - 1);
    setParams(
      (p) => {
        p.delete("page");
        p.delete("find");
        return p;
      },
      { replace: true },
    );
  }, [ready, page, find, setParams]);
}

export function ViewerPage() {
  const { documentId = "" } = useParams();
  const doc = useDocument(documentId);
  useFormEvents(documentId);
  const room = useDocumentRoom(doc.data?.id, doc.data !== undefined);
  useThreadLink(doc.data?.status === "ready");
  const { pdf, error, retry } = usePdf(doc.data, viewSource);
  usePageLink(pdf !== null);
  const thumbnailsOpen = useViewer((s) => s.thumbnailsOpen);
  const searchOpen = useViewer((s) => s.searchOpen);
  const commentsOpen = useAnnotationEditor((s) => s.commentsOpen);
  const group = useViewer((s) => s.group);
  const versionsOpen = usePageOpsUi((s) => s.versionsOpen);
  const activityOpen = useActivityUi((s) => s.open);
  const aiOpen = useAiPanel((s) => s.open);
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
      <ContextToolbar pdf={pdf} doc={d} />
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
        {aiOpen && d.status === "ready" ? <AiPanel doc={d} /> : null}
        {activityOpen && (d.my_permission === "editor" || d.my_permission === "owner") ? (
          <ActivityPanel documentId={d.id} />
        ) : null}
        <RightRail documentId={d.id} />
      </div>
      <SignatureDialog />
    </div>
  );
}
