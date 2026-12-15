/** Annotation editor state (Zustand): styles, selection, undo/redo, comments panel. */
import { create } from "zustand";

import { errorMessage } from "@/lib/problem";

import type { AnnotationOps } from "./api";
import {
  EMPTY_HISTORY,
  record,
  redoOp,
  takeRedo,
  takeUndo,
  undoOp,
  type History,
  type HistoryEntry,
  type Op,
} from "./history";
import type { AnnotationStyle, DrawingTool } from "./types";

export const PALETTE = ["#ffd400", "#ff6b6b", "#4dabf7", "#51cf66", "#cc5de8", "#212529"] as const;
export const STROKE_WIDTHS = [1, 2, 4, 8] as const;

const DEFAULT_STYLES: Record<DrawingTool, AnnotationStyle> = {
  highlight: { color: "#ffd400", opacity: 0.4 },
  underline: { color: "#4dabf7" },
  strikeout: { color: "#ff6b6b" },
  note: { color: "#ffd400", icon: "Comment" },
  freetext: { color: "#212529", font_size: 14 },
  ink: { color: "#4dabf7", stroke_width: 2 },
  rectangle: { color: "#ff6b6b", stroke_width: 2 },
  ellipse: { color: "#ff6b6b", stroke_width: 2 },
  line: { color: "#212529", stroke_width: 2 },
  arrow: { color: "#212529", stroke_width: 2 },
  eraser: {},
  redaction: { color: "#000000" },
  "redact-area": { color: "#000000" },
  signature: { color: "#1c3a8a" },
};

/** Where a new comment thread will attach. */
export type ComposeTarget = { annotationId: string; pageIndex: number } | { pageIndex: number };

export interface Permissions {
  annotate: boolean;
  comment: boolean;
  /** Change or delete other people's annotations (editor and owner). */
  editOthers: boolean;
  redact: boolean;
  /** Fill forms and place signatures (editor and owner; `document.sign`). */
  sign: boolean;
}

const NONE: Permissions = {
  annotate: false,
  comment: false,
  editOthers: false,
  redact: false,
  sign: false,
};

export function permissionsFor(role: "viewer" | "commenter" | "editor" | "owner"): Permissions {
  const level = { viewer: 1, commenter: 2, editor: 3, owner: 4 }[role];
  return {
    annotate: level >= 2,
    comment: level >= 2,
    editOthers: level >= 3,
    redact: level >= 3,
    sign: level >= 3,
  };
}

interface AnnotationState {
  ops: AnnotationOps | null;
  me: string | null;
  can: Permissions;
  styles: Record<DrawingTool, AnnotationStyle>;
  selectedId: string | null;
  /** Free text or note whose text is being edited. */
  editingId: string | null;
  history: History;
  busy: boolean;
  commentsOpen: boolean;
  compose: ComposeTarget | null;
  focusThreadId: string | null;
  notice: string | null;

  bind: (ops: AnnotationOps | null, me: string | null, can: Permissions) => void;
  setStyle: (tool: DrawingTool, change: AnnotationStyle) => void;
  select: (id: string | null) => void;
  edit: (id: string | null) => void;
  push: (entry: HistoryEntry) => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  /** Run a write and surface failures as a notice instead of throwing. */
  attempt: (fn: () => Promise<unknown>) => Promise<boolean>;
  openComments: (open: boolean, compose?: ComposeTarget | null) => void;
  focusThread: (id: string | null) => void;
  say: (notice: string | null) => void;
}

async function run(ops: AnnotationOps, op: Op): Promise<void> {
  if (op.op === "delete") await ops.remove(op.id);
  else if (op.op === "restore") await ops.restore(op.id);
  else await ops.update(op.id, op.to);
}

export const useAnnotationEditor = create<AnnotationState>()((set, get) => ({
  ops: null,
  me: null,
  can: NONE,
  styles: DEFAULT_STYLES,
  selectedId: null,
  editingId: null,
  history: EMPTY_HISTORY,
  busy: false,
  commentsOpen: false,
  compose: null,
  focusThreadId: null,
  notice: null,

  bind: (ops, me, can) =>
    set({
      ops,
      me,
      can,
      selectedId: null,
      editingId: null,
      history: EMPTY_HISTORY,
      compose: null,
      focusThreadId: null,
      notice: null,
    }),
  setStyle: (tool, change) =>
    set({ styles: { ...get().styles, [tool]: { ...get().styles[tool], ...change } } }),
  select: (selectedId) => set({ selectedId, editingId: null }),
  edit: (editingId) => set({ editingId, ...(editingId ? { selectedId: editingId } : {}) }),
  push: (entry) => set({ history: record(get().history, entry) }),

  undo: async () => {
    const { ops, history, busy } = get();
    const taken = takeUndo(history);
    if (!ops || !taken || busy) return;
    set({ history: taken[1], busy: true, selectedId: null, editingId: null });
    await get().attempt(() => run(ops, undoOp(taken[0])));
    set({ busy: false });
  },
  redo: async () => {
    const { ops, history, busy } = get();
    const taken = takeRedo(history);
    if (!ops || !taken || busy) return;
    set({ history: taken[1], busy: true, selectedId: null, editingId: null });
    await get().attempt(() => run(ops, redoOp(taken[0])));
    set({ busy: false });
  },
  attempt: async (fn) => {
    try {
      await fn();
      return true;
    } catch (err) {
      set({ notice: errorMessage(err) });
      return false;
    }
  },
  openComments: (commentsOpen, compose = null) => set({ commentsOpen, compose }),
  focusThread: (focusThreadId) => set({ focusThreadId }),
  say: (notice) => set({ notice }),
}));
