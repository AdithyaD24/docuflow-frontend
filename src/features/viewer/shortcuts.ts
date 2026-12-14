import { useEffect } from "react";

import { useAnnotationEditor } from "../annotations/store";
import { useViewer } from "./store";

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/** Viewer keyboard shortcuts (spec §12). Returns true when the event was handled. */
export function handleViewerKey(
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "target">,
): boolean {
  const s = useViewer.getState();
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "f") {
    s.setSearchOpen(true);
    return true;
  }
  if (e.key === "Escape" && s.searchOpen) {
    s.setSearchOpen(false);
    return true;
  }
  if (isTyping(e.target) || e.altKey) return false;
  const ed = useAnnotationEditor.getState();
  if (mod && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")) {
    if (e.key.toLowerCase() === "y" || e.shiftKey) void ed.redo();
    else void ed.undo();
    return true;
  }
  if ((e.key === "Delete" || e.key === "Backspace") && ed.selectedId && ed.ops) {
    const id = ed.selectedId;
    const ops = ed.ops;
    ed.push({ kind: "delete", id });
    ed.select(null);
    void ed.attempt(() => ops.remove(id));
    return true;
  }
  if (e.key === "Escape" && (ed.selectedId || s.tool !== "select")) {
    ed.select(null);
    s.setTool("select");
    return true;
  }
  if (mod) {
    if (e.key === "=" || e.key === "+") s.zoomStep(1);
    else if (e.key === "-") s.zoomStep(-1);
    else if (e.key === "0") s.setZoom(1);
    else return false;
    return true;
  }
  switch (e.key) {
    case "v":
    case "V":
      s.setTool("select");
      return true;
    case "h":
    case "H":
      s.setTool("hand");
      return true;
    case "r":
      s.rotateView(90);
      return true;
    case "R":
      s.rotateView(-90);
      return true;
    case "PageDown":
    case "n":
    case "j":
      s.goToPage(s.currentPage + 1);
      return true;
    case "PageUp":
    case "p":
    case "k":
      s.goToPage(s.currentPage - 1);
      return true;
    case "Home":
      s.goToPage(0);
      return true;
    case "End":
      s.goToPage(s.pageCount - 1);
      return true;
    default:
      return false;
  }
}

export function useViewerShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (handleViewerKey(e)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
