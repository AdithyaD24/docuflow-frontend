import { create } from "zustand";

export type AiTab = "chat" | "summary" | "extract";

/** The AI side panel: open or not, and which tab. */
export const useAiPanel = create<{
  open: boolean;
  tab: AiTab;
  show: (tab: AiTab) => void;
  close: () => void;
}>((set) => ({
  open: false,
  tab: "chat",
  show: (tab) => set({ open: true, tab }),
  close: () => set({ open: false }),
}));
