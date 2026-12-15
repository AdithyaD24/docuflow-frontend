import { create } from "zustand";

/** Whether the activity side panel is open. */
export const useActivityUi = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
