/**
 * Undo/redo for annotation edits (spec §16 Phase 4). Pure data: each entry says what happened,
 * and `undoOp`/`redoOp` say which server call reverses or replays it. Deletes are soft on the
 * server, so undoing one restores the same annotation (backend D-042).
 */
import type { AnnotationStyle, Geometry } from "./types";

export interface Snapshot {
  geometry: Geometry;
  style: AnnotationStyle;
  content: string | null;
}

export type HistoryEntry =
  | { kind: "create"; id: string }
  | { kind: "delete"; id: string }
  | { kind: "update"; id: string; before: Snapshot; after: Snapshot };

export type Op =
  | { op: "delete"; id: string }
  | { op: "restore"; id: string }
  | { op: "patch"; id: string; to: Snapshot };

export interface History {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export const EMPTY_HISTORY: History = { past: [], future: [] };
export const HISTORY_LIMIT = 100;

/** Record a new action: it becomes undoable and clears the redo stack. */
export function record(h: History, entry: HistoryEntry, limit = HISTORY_LIMIT): History {
  return { past: [...h.past, entry].slice(-limit), future: [] };
}

export function undoOp(e: HistoryEntry): Op {
  switch (e.kind) {
    case "create":
      return { op: "delete", id: e.id };
    case "delete":
      return { op: "restore", id: e.id };
    case "update":
      return { op: "patch", id: e.id, to: e.before };
  }
}

export function redoOp(e: HistoryEntry): Op {
  switch (e.kind) {
    case "create":
      return { op: "restore", id: e.id };
    case "delete":
      return { op: "delete", id: e.id };
    case "update":
      return { op: "patch", id: e.id, to: e.after };
  }
}

/** The entry to undo and the history after undoing it, or null when there is nothing. */
export function takeUndo(h: History): [HistoryEntry, History] | null {
  const entry = h.past.at(-1);
  if (!entry) return null;
  return [entry, { past: h.past.slice(0, -1), future: [...h.future, entry] }];
}

export function takeRedo(h: History): [HistoryEntry, History] | null {
  const entry = h.future.at(-1);
  if (!entry) return null;
  return [entry, { past: [...h.past, entry], future: h.future.slice(0, -1) }];
}
