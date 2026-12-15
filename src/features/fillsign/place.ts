import type { Point } from "@/lib/pdfCoords";

import { useViewer } from "../viewer/store";
import type { SavedSignature } from "./api";
import { useFillSign, type PendingSignature } from "./store";

/** Arm the "signature" tool with this signature: the next click on a page places it. */
export function placeSignature(sig: PendingSignature) {
  useFillSign.getState().setPending(sig);
  useFillSign.getState().openDialog(false);
  const viewer = useViewer.getState();
  viewer.setGroup("fill-sign");
  viewer.setTool("signature");
}

export function fromSaved(s: SavedSignature): PendingSignature {
  return {
    strokes: s.strokes ? s.strokes.map((st) => st.map(([u = 0, v = 0]): Point => [u, v])) : null,
    text: s.text ?? null,
    aspectRatio: s.aspect_ratio,
  };
}
