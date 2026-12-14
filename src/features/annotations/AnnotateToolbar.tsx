import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Circle,
  Eraser,
  FileDown,
  FileUp,
  Highlighter,
  MessageSquarePlus,
  Minus,
  MoreHorizontal,
  MousePointer2,
  PenTool,
  Square,
  StickyNote,
  Strikethrough,
  Trash2,
  Type,
  Underline,
} from "lucide-react";
import { useRef, type ReactNode } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { IconButton } from "../viewer/IconButton";
import { useViewer, type Tool } from "../viewer/store";
import { exportXfdf, importXfdf } from "./api";
import { PALETTE, STROKE_WIDTHS, useAnnotationEditor } from "./store";
import type { DrawingTool } from "./types";

const TOOLS: { tool: DrawingTool; label: string; icon: ReactNode }[] = [
  { tool: "highlight", label: "Highlight text", icon: <Highlighter /> },
  { tool: "underline", label: "Underline text", icon: <Underline /> },
  { tool: "strikeout", label: "Strike out text", icon: <Strikethrough /> },
  { tool: "note", label: "Sticky note", icon: <StickyNote /> },
  { tool: "freetext", label: "Text box", icon: <Type /> },
  { tool: "ink", label: "Draw", icon: <PenTool /> },
  { tool: "rectangle", label: "Rectangle", icon: <Square /> },
  { tool: "ellipse", label: "Ellipse", icon: <Circle /> },
  { tool: "line", label: "Line", icon: <Minus /> },
  { tool: "arrow", label: "Arrow", icon: <ArrowUpRight /> },
  { tool: "eraser", label: "Eraser", icon: <Eraser /> },
];

const STROKED: readonly Tool[] = ["ink", "rectangle", "ellipse", "line", "arrow"];

function Separator() {
  return <div className="bg-border mx-1 h-6 w-px" aria-hidden />;
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Context toolbar for the "Annotate" group. */
export function AnnotateTools({ documentId, fileName }: { documentId: string; fileName: string }) {
  const qc = useQueryClient();
  const tool = useViewer((s) => s.tool);
  const setTool = useViewer((s) => s.setTool);
  const can = useAnnotationEditor((s) => s.can);
  const styles = useAnnotationEditor((s) => s.styles);
  const selectedId = useAnnotationEditor((s) => s.selectedId);
  const fileRef = useRef<HTMLInputElement>(null);
  const { setStyle, attempt, say } = useAnnotationEditor.getState();

  const styleTool = (tool in styles ? tool : null) as DrawingTool | null;
  const current = styleTool ? styles[styleTool] : null;

  const removeSelected = () => {
    const { ops, push, select } = useAnnotationEditor.getState();
    if (!ops || !selectedId) return;
    push({ kind: "delete", id: selectedId });
    select(null);
    void attempt(() => ops.remove(selectedId));
  };

  const commentOnSelected = () => {
    const { ops, openComments } = useAnnotationEditor.getState();
    const a = selectedId ? ops?.get(selectedId) : undefined;
    if (a) openComments(true, { annotationId: a.id, pageIndex: a.page_index });
  };

  if (!can.annotate) {
    return (
      <p className="text-muted-foreground px-2 text-sm">
        You can view this document but not annotate it.
      </p>
    );
  }

  return (
    <>
      <IconButton
        label="Select"
        shortcut="V"
        active={tool === "select"}
        onClick={() => setTool("select")}
      >
        <MousePointer2 />
      </IconButton>
      {TOOLS.map((t) => (
        <IconButton
          key={t.tool}
          label={t.label}
          active={tool === t.tool}
          onClick={() => setTool(t.tool)}
        >
          {t.icon}
        </IconButton>
      ))}
      {styleTool && current && styleTool !== "eraser" ? (
        <>
          <Separator />
          <div role="radiogroup" aria-label="Color" className="flex items-center gap-1">
            {PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={current.color === c}
                aria-label={`Color ${c}`}
                className={cn(
                  "size-5 rounded-full ring-offset-2 transition",
                  current.color === c ? "ring-primary ring-2" : "ring-border ring-1",
                )}
                style={{ backgroundColor: c }}
                onClick={() => setStyle(styleTool, { color: c })}
              />
            ))}
          </div>
          {STROKED.includes(styleTool) ? (
            <select
              aria-label="Stroke width"
              className="border-border bg-background ml-1 h-7 rounded-md border px-1 text-sm"
              value={current.stroke_width ?? 2}
              onChange={(e) => setStyle(styleTool, { stroke_width: Number(e.target.value) })}
            >
              {STROKE_WIDTHS.map((w) => (
                <option key={w} value={w}>
                  {w} pt
                </option>
              ))}
            </select>
          ) : null}
        </>
      ) : null}
      <Separator />
      <IconButton label="Comment on selection" disabled={!selectedId} onClick={commentOnSelected}>
        <MessageSquarePlus />
      </IconButton>
      <IconButton
        label="Delete selection"
        shortcut="Delete"
        disabled={!selectedId}
        onClick={removeSelected}
      >
        <Trash2 />
      </IconButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label="More annotation actions">
            <MoreHorizontal />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onSelect={() =>
              void attempt(async () => {
                await useAnnotationEditor.getState().ops?.settled();
                save(await exportXfdf(documentId), `${fileName.replace(/\.pdf$/i, "")}.xfdf`);
              })
            }
          >
            <FileDown /> Export annotations (XFDF)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => fileRef.current?.click()}>
            <FileUp /> Import annotations (XFDF)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileRef}
        type="file"
        accept=".xfdf,application/vnd.adobe.xfdf,application/xml,text/xml"
        className="hidden"
        aria-label="XFDF file to import"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (!file) return;
          void attempt(async () => {
            const r = await importXfdf(qc, documentId, file);
            say(
              `Imported ${String(r.imported)} annotation${r.imported === 1 ? "" : "s"}` +
                (r.skipped_count ? `; skipped ${String(r.skipped_count)}` : ""),
            );
          });
        }}
      />
    </>
  );
}
