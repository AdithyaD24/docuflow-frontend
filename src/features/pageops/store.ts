import { create } from "zustand";

interface PageOpsUi {
  versionsOpen: boolean;
  setVersionsOpen: (open: boolean) => void;
}

export const usePageOpsUi = create<PageOpsUi>((set) => ({
  versionsOpen: false,
  setVersionsOpen: (versionsOpen) => set({ versionsOpen }),
}));
