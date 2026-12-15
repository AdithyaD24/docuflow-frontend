import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { errorMessage } from "@/lib/problem";

import { fromServer } from "../annotations/api";
import { permissionsFor, useAnnotationEditor } from "../annotations/store";
import { PageNavigator, ZoomControl } from "../viewer/ContextToolbar";
import { DocumentCanvas } from "../viewer/DocumentCanvas";
import type { PageBox } from "../viewer/layout";
import { useViewer } from "../viewer/store";
import { usePdf } from "../viewer/usePdf";
import { guestApi } from "./api";

/**
 * Read-only viewer for someone without an account who opened a share link. Every call carries
 * the short-lived share token (held in memory only); nothing here can write.
 */
export function GuestViewer({ shareToken }: { shareToken: string }) {
  const doc = useQuery({
    queryKey: ["guest", shareToken, "document"],
    queryFn: () => guestApi.document(shareToken),
    retry: false,
  });
  const annotations = useQuery({
    queryKey: ["guest", shareToken, "annotations"],
    enabled: doc.data?.status === "ready",
    queryFn: async () => (await guestApi.annotations(shareToken)).items.map(fromServer),
  });
  const source = useMemo(
    () => (_id: string, signal?: AbortSignal) => guestApi.view(shareToken, signal),
    [shareToken],
  );
  const { pdf, error, retry } = usePdf(doc.data, source);
  const reset = useViewer((s) => s.reset);
  const pageCount = doc.data?.pages.length ?? 0;
  useEffect(() => reset(pageCount), [pageCount, reset]);
  useEffect(() => {
    // No ops: the editor can't write, and viewer permissions hide every tool.
    useAnnotationEditor.getState().bind(null, null, permissionsFor("viewer"));
    useViewer.getState().setGroup("popular");
  }, []);
  useEffect(() => {
    if (doc.data) document.title = `${doc.data.name} · DocuFlow`;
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

  let body: React.ReactNode;
  if (doc.isError) {
    body = (
      <ErrorState title="This shared document isn't available" message={errorMessage(doc.error)} />
    );
  } else if (error) {
    body = (
      <ErrorState title="Couldn't load the PDF" message={errorMessage(error)} onRetry={retry} />
    );
  } else if (!doc.data || !pdf) {
    body = (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Opening shared document" />
      </div>
    );
  } else {
    body = (
      <DocumentCanvas
        pdf={pdf}
        pages={pages}
        annotations={annotations.data ?? []}
        documentId={doc.data.id}
      />
    );
  }

  return (
    <div className="flex h-full flex-col">
      <header className="border-border bg-background flex h-12 shrink-0 items-center gap-3 border-b px-3">
        <span className="font-semibold">DocuFlow</span>
        <h1 className="truncate text-sm font-medium">{doc.data?.name ?? "Shared document"}</h1>
        <span className="bg-muted text-muted-foreground inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs">
          <Eye className="size-3" aria-hidden /> View only
        </span>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-muted-foreground hidden text-xs sm:inline">
            Sign in to comment or keep this document
          </span>
          <Button asChild size="sm" variant="outline">
            <Link to="/login" state={{ from: `/s${window.location.hash}` }}>
              Sign in
            </Link>
          </Button>
        </div>
      </header>
      <div
        role="toolbar"
        aria-label="Viewer tools"
        className="border-border bg-background flex h-11 shrink-0 items-center gap-1 border-b px-2"
      >
        <ZoomControl />
        <div className="bg-border mx-1 h-6 w-px" aria-hidden />
        <PageNavigator />
      </div>
      <main className="relative min-h-0 flex-1">{body}</main>
    </div>
  );
}
