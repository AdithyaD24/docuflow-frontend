import { create } from "zustand";

import { clamp } from "@/lib/utils";

import type { DrawingTool } from "../annotations/types";

import { MAX_ZOOM, MIN_ZOOM, nextZoom } from "./layout";
import type { SearchHit } from "./search";

export type Tool = "select" | "hand" | DrawingTool;
export type ZoomMode = "custom" | "fit-width" | "fit-page";
export type ToolGroup =
  "popular" | "fill-sign" | "annotate" | "edit-text" | "security" | "organize" | "explore";

export interface ScrollRequest {
  page: number;
  /** Optional y offset inside the page, in CSS px at the current zoom. */
  offset?: number;
  nonce: number;
}

export interface SearchState {
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  hits: SearchHit[];
  active: number;
  status: "idle" | "searching" | "done";
  scanned: number;
}

const EMPTY_SEARCH: SearchState = {
  query: "",
  caseSensitive: false,
  wholeWord: false,
  hits: [],
  active: -1,
  status: "idle",
  scanned: 0,
};

interface ViewerState {
  zoom: number;
  zoomMode: ZoomMode;
  /** Extra view-only rotation (persistent rotation is a page operation, Phase 6). */
  viewRotation: number;
  tool: Tool;
  group: ToolGroup;
  currentPage: number;
  pageCount: number;
  thumbnailsOpen: boolean;
  searchOpen: boolean;
  scrollRequest: ScrollRequest | null;
  search: SearchState;

  reset: (pageCount: number) => void;
  setZoom: (zoom: number, mode?: ZoomMode) => void;
  zoomStep: (direction: 1 | -1) => void;
  setZoomMode: (mode: ZoomMode) => void;
  rotateView: (delta: 90 | -90) => void;
  setTool: (tool: Tool) => void;
  setGroup: (group: ToolGroup) => void;
  setCurrentPage: (page: number) => void;
  goToPage: (page: number, offset?: number) => void;
  toggleThumbnails: () => void;
  setSearchOpen: (open: boolean) => void;
  patchSearch: (change: Partial<SearchState>) => void;
  stepHit: (direction: 1 | -1) => void;
}

let nonce = 0;

export const useViewer = create<ViewerState>()((set, get) => ({
  zoom: 1,
  zoomMode: "fit-width",
  viewRotation: 0,
  tool: "select",
  group: "popular",
  currentPage: 0,
  pageCount: 0,
  thumbnailsOpen: true,
  searchOpen: false,
  scrollRequest: null,
  search: EMPTY_SEARCH,

  reset: (pageCount) =>
    set({
      pageCount,
      currentPage: 0,
      viewRotation: 0,
      zoomMode: "fit-width",
      tool: "select",
      scrollRequest: null,
      search: EMPTY_SEARCH,
      searchOpen: false,
    }),
  setZoom: (zoom, mode = "custom") =>
    set({ zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM), zoomMode: mode }),
  zoomStep: (direction) => set({ zoom: nextZoom(get().zoom, direction), zoomMode: "custom" }),
  setZoomMode: (zoomMode) => set({ zoomMode }),
  rotateView: (delta) => set({ viewRotation: (get().viewRotation + delta + 360) % 360 }),
  setTool: (tool) => set({ tool }),
  // Leaving the Annotate group puts drawing tools away.
  setGroup: (group) =>
    set({ group, ...(group !== "annotate" && get().tool !== "hand" ? { tool: "select" } : {}) }),
  setCurrentPage: (currentPage) => {
    if (currentPage !== get().currentPage) set({ currentPage });
  },
  goToPage: (page, offset) => {
    const target = clamp(Math.round(page), 0, Math.max(0, get().pageCount - 1));
    set({
      currentPage: target,
      scrollRequest: { page: target, ...(offset !== undefined ? { offset } : {}), nonce: ++nonce },
    });
  },
  toggleThumbnails: () => set({ thumbnailsOpen: !get().thumbnailsOpen }),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  patchSearch: (change) => set({ search: { ...get().search, ...change } }),
  stepHit: (direction) => {
    const { hits, active } = get().search;
    if (!hits.length) return;
    const next = (active + direction + hits.length) % hits.length;
    set({ search: { ...get().search, active: next } });
  },
}));
