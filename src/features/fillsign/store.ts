import { create } from "zustand";

import type { Point } from "@/lib/pdfCoords";

/** The signature waiting to be placed with the "signature" tool. */
export interface PendingSignature {
  strokes: Point[][] | null;
  text: string | null;
  aspectRatio: number;
}

interface FillSignState {
  pending: PendingSignature | null;
  dialogOpen: boolean;
  setPending: (pending: PendingSignature | null) => void;
  openDialog: (open: boolean) => void;
}

export const useFillSign = create<FillSignState>((set) => ({
  pending: null,
  dialogOpen: false,
  setPending: (pending) => set({ pending }),
  openDialog: (dialogOpen) => set({ dialogOpen }),
}));
