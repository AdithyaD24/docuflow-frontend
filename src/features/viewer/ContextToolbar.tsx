import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Hand,
  MousePointer2,
  PanelLeft,
  Redo2,
  RotateCw,
  Undo2,
  Volume2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { AnnotateTools } from "../annotations/AnnotateToolbar";
import { useAnnotationEditor } from "../annotations/store";
import type { DocumentDetail } from "../documents/types";
import { FillSignTools } from "../fillsign/FillSignTools";
import { ExploreTools } from "../ai/ExploreTools";
import { SecurityTools } from "../security/SecurityTools";
import { readAloud } from "./actions";
import { IconButton } from "./IconButton";
import { ZOOM_STEPS } from "./layout";
import { useViewer } from "./store";

function Separator() {
  return <div className="bg-border mx-1 h-6 w-px" aria-hidden />;
}

export function PageNavigator() {
  const current = useViewer((s) => s.currentPage);
  const count = useViewer((s) => s.pageCount);
  const goToPage = useViewer((s) => s.goToPage);
  // null while not editing: the field then shows the live current page.
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <div className="flex items-center gap-1">
      <IconButton
        label="Previous page"
        shortcut="PageUp"
        disabled={current <= 0}
        onClick={() => goToPage(current - 1)}
      >
        <ChevronLeft />
      </IconButton>
      <form
        className="flex items-center gap-1 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number.parseInt(draft ?? "", 10);
          if (Number.isFinite(n)) goToPage(n - 1);
          setDraft(null);
        }}
      >
        <input
          aria-label="Page number"
          inputMode="numeric"
          className="border-border bg-background h-7 w-12 rounded-md border text-center tabular-nums"
          value={draft ?? String(current + 1)}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
          onBlur={() => setDraft(null)}
        />
        <span className="text-muted-foreground tabular-nums">/ {count}</span>
      </form>
      <IconButton
        label="Next page"
        shortcut="PageDown"
        disabled={current >= count - 1}
        onClick={() => goToPage(current + 1)}
      >
        <ChevronRight />
      </IconButton>
    </div>
  );
}

export function ZoomControl() {
  const zoom = useViewer((s) => s.zoom);
  const mode = useViewer((s) => s.zoomMode);
  const { zoomStep, setZoom, setZoomMode } = useViewer.getState();
  return (
    <div className="flex items-center gap-1">
      <IconButton label="Zoom out" shortcut="Control+-" onClick={() => zoomStep(-1)}>
        <ZoomOut />
      </IconButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="w-24 justify-between tabular-nums"
            aria-label={`Zoom ${Math.round(zoom * 100)} percent`}
          >
            {mode === "fit-width"
              ? "Fit width"
              : mode === "fit-page"
                ? "Fit page"
                : `${Math.round(zoom * 100)}%`}
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setZoomMode("fit-width")}>Fit width</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setZoomMode("fit-page")}>Fit page</DropdownMenuItem>
          <DropdownMenuSeparator />
          {ZOOM_STEPS.map((z) => (
            <DropdownMenuItem key={z} onSelect={() => setZoom(z)}>
              {Math.round(z * 100)}%
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <IconButton label="Zoom in" shortcut="Control+=" onClick={() => zoomStep(1)}>
        <ZoomIn />
      </IconButton>
    </div>
  );
}

function UndoRedo() {
  const canUndo = useAnnotationEditor((s) => s.history.past.length > 0 && !s.busy);
  const canRedo = useAnnotationEditor((s) => s.history.future.length > 0 && !s.busy);
  const { undo, redo } = useAnnotationEditor.getState();
  return (
    <>
      <IconButton label="Undo" shortcut="Control+Z" disabled={!canUndo} onClick={() => void undo()}>
        <Undo2 />
      </IconButton>
      <IconButton label="Redo" shortcut="Control+Y" disabled={!canRedo} onClick={() => void redo()}>
        <Redo2 />
      </IconButton>
    </>
  );
}

/** Context toolbar for the active tool group (spec §12). */
export function ContextToolbar({
  pdf,
  doc,
}: {
  pdf: PDFDocumentProxy | null;
  doc: DocumentDetail;
}) {
  const tool = useViewer((s) => s.tool);
  const group = useViewer((s) => s.group);
  const thumbnailsOpen = useViewer((s) => s.thumbnailsOpen);
  const { setTool, toggleThumbnails, rotateView } = useViewer.getState();
  return (
    <div
      role="toolbar"
      aria-label={
        group === "annotate"
          ? "Annotation tools"
          : group === "security"
            ? "Security tools"
            : group === "fill-sign"
              ? "Fill and sign tools"
              : group === "explore"
                ? "AI tools"
                : "Viewer tools"
      }
      className="border-border bg-background flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b px-2"
    >
      <IconButton label="Page thumbnails" active={thumbnailsOpen} onClick={toggleThumbnails}>
        <PanelLeft />
      </IconButton>
      {group === "annotate" ? (
        <AnnotateTools documentId={doc.id} fileName={doc.name} />
      ) : group === "security" ? (
        <SecurityTools doc={doc} />
      ) : group === "fill-sign" ? (
        <FillSignTools doc={doc} />
      ) : group === "explore" ? (
        <ExploreTools />
      ) : (
        <>
          <IconButton
            label="Read page aloud"
            disabled={!pdf}
            onClick={() => pdf && void readAloud(pdf, useViewer.getState().currentPage)}
          >
            <Volume2 />
          </IconButton>
          <IconButton label="Rotate view" shortcut="R" onClick={() => rotateView(90)}>
            <RotateCw />
          </IconButton>
          <Separator />
          <IconButton
            label="Select text"
            shortcut="V"
            active={tool === "select"}
            onClick={() => setTool("select")}
          >
            <MousePointer2 />
          </IconButton>
          <IconButton
            label="Hand (pan)"
            shortcut="H"
            active={tool === "hand"}
            onClick={() => setTool("hand")}
          >
            <Hand />
          </IconButton>
        </>
      )}
      <UndoRedo />
      <Separator />
      <ZoomControl />
      <Separator />
      <PageNavigator />
    </div>
  );
}
