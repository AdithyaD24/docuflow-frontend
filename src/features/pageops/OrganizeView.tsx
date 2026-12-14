import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Combine,
  FileOutput,
  FilePlus2,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  Undo2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { DocumentDetail, PageOut } from "../documents/types";
import { IconButton } from "../viewer/IconButton";
import { useViewer } from "../viewer/store";
import { createdDocuments, newKey, start, useJobRunner, versionOf } from "./api";
import { DocumentPicker } from "./DocumentPicker";
import {
  initialTiles,
  isDirty,
  kept,
  move,
  rotate,
  selectedPages,
  toggleDeleted,
  toPlan,
  type Tile,
} from "./organize";
import { SplitDialog } from "./SplitDialog";

function TileView({
  tile,
  page,
  index,
  selected,
  onSelect,
}: {
  tile: Tile;
  page: PageOut | undefined;
  index: number;
  selected: boolean;
  onSelect: (id: string, extend: boolean) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tile.id,
  });
  const rotation = (page?.rotation ?? 0) + tile.rotate;
  const quarter = rotation % 180 !== 0;
  const w = page?.width_pt ?? 612;
  const h = page?.height_pt ?? 792;
  const ratio = quarter ? w / h : h / w;
  const box = 132;
  // The PNG already includes the page's stored rotation; only the extra rotation is applied.
  const imgRatio = (page?.rotation ?? 0) % 180 !== 0 ? w / h : h / w;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("list-none", isDragging && "z-10 opacity-80")}
    >
      <div
        {...attributes}
        {...listeners}
        role="button"
        aria-pressed={selected}
        aria-label={`Page ${String(tile.page)}${tile.deleted ? " (will be deleted)" : ""}${tile.rotate ? `, rotated ${String(tile.rotate)}°` : ""}. Position ${String(index + 1)}. Drag or use space and arrow keys to move.`}
        onClick={(e) => onSelect(tile.id, e.shiftKey || e.metaKey || e.ctrlKey)}
        className={cn(
          "flex cursor-grab flex-col items-center gap-1 rounded-md p-2 outline-none",
          "focus-visible:ring-ring focus-visible:ring-2",
          selected ? "bg-primary/10 ring-primary ring-2" : "hover:bg-muted",
        )}
      >
        <div
          className="relative flex items-center justify-center"
          style={{ width: box, height: Math.round(box * Math.max(ratio, 1 / ratio)) }}
        >
          <div
            className={cn(
              "ring-border overflow-hidden bg-white shadow-sm ring-1 transition-transform",
              tile.deleted && "opacity-30 grayscale",
            )}
            style={{
              width: imgRatio >= 1 ? box / imgRatio : box,
              height: imgRatio >= 1 ? box : box * imgRatio,
              transform: tile.rotate ? `rotate(${String(tile.rotate)}deg)` : undefined,
            }}
          >
            {page?.thumbnail_url ? (
              <img
                src={page.thumbnail_url}
                alt=""
                draggable={false}
                className="size-full object-contain"
              />
            ) : null}
          </div>
          {tile.deleted ? (
            <Trash2 className="text-destructive absolute size-8" aria-hidden />
          ) : null}
        </div>
        <span className="text-muted-foreground text-xs tabular-nums">{tile.page}</span>
      </div>
    </li>
  );
}

/** Organize (spec §12): drag-and-drop page grid; Apply submits everything as one job. */
export function OrganizeView({ doc }: { doc: DocumentDetail }) {
  const navigate = useNavigate();
  const run = useJobRunner();
  const setGroup = useViewer((s) => s.setGroup);
  // ViewerPage keys this view by version, so a new version starts a fresh working copy.
  const [tiles, setTiles] = useState(() => initialTiles(doc.pages.length));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"insert" | "merge" | "split" | null>(null);
  const [applyKey, setApplyKey] = useState(newKey);
  const canEdit = doc.my_permission === "editor" || doc.my_permission === "owner";
  const pages = useMemo(() => new Map(doc.pages.map((p) => [String(p.page_index + 1), p])), [doc]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) setTiles(move(tiles, String(active.id), String(over.id)));
  };
  const onSelect = (id: string, extend: boolean) => {
    setSelected((s) => {
      const next = new Set(extend ? s : []);
      if (extend && s.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const target = selected.size ? selected : new Set(tiles.map((t) => t.id));
  const dirty = isDirty(tiles);
  const plan = toPlan(tiles);

  const go = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const apply = () =>
    go(async () => {
      if (!plan) return;
      const job = await run(() => start.organize(doc.id, plan, applyKey), {
        label: "Applying page changes",
        success: (j) => `Saved as version ${versionOf(j)}`,
        documentId: doc.id,
      });
      // A new attempt gets a new key; a retry of the same click reuses it.
      setApplyKey(newKey());
      if (job) setSelected(new Set());
    });

  const extract = () =>
    go(async () => {
      const job = await run(() => start.extract(doc.id, selectedPages(tiles, selected)), {
        label: "Extracting pages",
        success: (j) => `Created ${createdDocuments(j)[0]?.name ?? "a new document"}`,
      });
      const made = job ? createdDocuments(job)[0] : undefined;
      if (made) void navigate(`/d/${made.document_id}`);
    });

  return (
    <div className="flex h-full flex-col">
      <div
        role="toolbar"
        aria-label="Organize pages"
        className="border-border bg-background flex flex-wrap items-center gap-1 border-b px-3 py-1.5"
      >
        <span className="text-muted-foreground mr-2 text-xs">
          {selected.size
            ? `${String(selected.size)} selected`
            : `${String(kept(tiles).length)} of ${String(tiles.length)} pages`}
        </span>
        <IconButton
          label={selected.size ? "Rotate selected left" : "Rotate all left"}
          disabled={!canEdit}
          onClick={() => setTiles(rotate(tiles, target, -90))}
        >
          <RotateCcw />
        </IconButton>
        <IconButton
          label={selected.size ? "Rotate selected right" : "Rotate all right"}
          disabled={!canEdit}
          onClick={() => setTiles(rotate(tiles, target, 90))}
        >
          <RotateCw />
        </IconButton>
        <IconButton
          label="Delete or keep selected pages"
          disabled={!canEdit || !selected.size}
          onClick={() => setTiles(toggleDeleted(tiles, selected))}
        >
          <Trash2 />
        </IconButton>
        <span className="bg-border mx-1 h-5 w-px" aria-hidden />
        <IconButton
          label="Extract selected pages to a new document"
          disabled={!selected.size || busy}
          onClick={() => void extract()}
        >
          <FileOutput />
        </IconButton>
        <IconButton
          label="Insert pages from another document"
          disabled={!canEdit || busy || dirty}
          onClick={() => setDialog("insert")}
        >
          <FilePlus2 />
        </IconButton>
        <IconButton label="Split into documents" disabled={busy} onClick={() => setDialog("split")}>
          <Scissors />
        </IconButton>
        <IconButton
          label="Merge with other documents"
          disabled={busy}
          onClick={() => setDialog("merge")}
        >
          <Combine />
        </IconButton>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={!dirty || busy}
            onClick={() => {
              setTiles(initialTiles(doc.pages.length));
              setSelected(new Set());
            }}
          >
            <Undo2 /> Reset
          </Button>
          <Button variant="outline" size="sm" onClick={() => setGroup("popular")}>
            Close
          </Button>
          <Button
            size="sm"
            disabled={!canEdit || !dirty || !plan || busy}
            title={plan ? undefined : "Keep at least one page"}
            onClick={() => void apply()}
          >
            Apply changes
          </Button>
        </div>
      </div>
      {!canEdit ? (
        <p className="text-muted-foreground border-b px-4 py-2 text-xs">
          You can view, extract, split and merge; changing pages needs edit access.
        </p>
      ) : null}
      <div className="bg-muted/40 min-h-0 flex-1 overflow-y-auto p-4">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext
            items={tiles.map((t) => t.id)}
            strategy={rectSortingStrategy}
            disabled={!canEdit}
          >
            <ol
              aria-label="Pages"
              className="grid grid-cols-[repeat(auto-fill,minmax(152px,1fr))] gap-3"
            >
              {tiles.map((t, i) => (
                <TileView
                  key={t.id}
                  tile={t}
                  page={pages.get(t.id)}
                  index={i}
                  selected={selected.has(t.id)}
                  onSelect={onSelect}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      </div>

      <DocumentPicker
        open={dialog === "insert"}
        onOpenChange={(o) => setDialog(o ? "insert" : null)}
        doc={doc}
        mode="single"
        title="Insert pages"
        description={
          selected.size
            ? `Pages are inserted after page ${String(Math.max(...selectedPages(tiles, selected)))}.`
            : "Pages are inserted at the end."
        }
        confirm="Insert"
        onConfirm={([source]) =>
          void go(async () => {
            if (!source) return;
            const after = selected.size
              ? Math.max(...selectedPages(tiles, selected))
              : doc.pages.length;
            await run(
              () => start.insert(doc.id, { source_document_id: source, after_page: after }),
              {
                label: "Inserting pages",
                success: (j) => `Saved as version ${versionOf(j)}`,
                documentId: doc.id,
              },
            );
          })
        }
      />
      <DocumentPicker
        open={dialog === "merge"}
        onOpenChange={(o) => setDialog(o ? "merge" : null)}
        doc={doc}
        mode="multiple"
        title="Merge documents"
        description={`The chosen documents are appended after “${doc.name}” in a new document.`}
        confirm="Merge"
        askName
        onConfirm={(ids, name) =>
          void go(async () => {
            const job = await run(() => start.merge([doc.id, ...ids], name ?? "Merged"), {
              label: "Merging documents",
              success: (j) => `Created ${createdDocuments(j)[0]?.name ?? "the merged document"}`,
            });
            const made = job ? createdDocuments(job)[0] : undefined;
            if (made) void navigate(`/d/${made.document_id}`);
          })
        }
      />
      <SplitDialog
        open={dialog === "split"}
        onOpenChange={(o) => setDialog(o ? "split" : null)}
        pageCount={doc.pages.length}
        onConfirm={(everyN) =>
          void go(async () => {
            await run(() => start.split(doc.id, everyN), {
              label: "Splitting",
              success: (j) => `Created ${String(createdDocuments(j).length)} documents`,
            });
          })
        }
      />
    </div>
  );
}
