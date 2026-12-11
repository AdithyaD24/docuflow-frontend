import type { PDFDocumentProxy } from "pdfjs-dist";
import { toast } from "sonner";

import { api, unwrap } from "@/lib/api";
import { errorMessage } from "@/lib/problem";

import { downloadDocument } from "../documents/queries";
import { pageText } from "./textContent";

export function copyLink(): void {
  const url = window.location.origin + window.location.pathname;
  navigator.clipboard.writeText(url).then(
    () => toast.success("Link copied. People need access to open it."),
    () => toast.error("Couldn't copy the link"),
  );
}

export function download(documentId: string): void {
  downloadDocument(documentId).catch((e: unknown) => toast.error(errorMessage(e)));
}

/** Print through a same-origin blob in a hidden iframe (the browser's PDF printer). */
export async function printDocument(documentId: string): Promise<void> {
  const id = toast.loading("Preparing to print…");
  try {
    const src = await unwrap(
      api.GET("/api/v1/documents/{document_id}/view", {
        params: { path: { document_id: documentId } },
      }),
    );
    const res = await fetch(src.url, { credentials: "omit" });
    if (!res.ok) throw new Error(`Storage answered ${res.status}`);
    const url = URL.createObjectURL(
      new Blob([await res.arrayBuffer()], { type: "application/pdf" }),
    );
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    frame.src = url;
    frame.onload = () => {
      toast.dismiss(id);
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => {
        frame.remove();
        URL.revokeObjectURL(url);
      }, 60_000);
    };
    document.body.appendChild(frame);
  } catch (e) {
    toast.error(errorMessage(e), { id });
  }
}

/** Read the current page aloud with the browser's speech synthesis. */
export async function readAloud(pdf: PDFDocumentProxy, pageIndex: number): Promise<void> {
  const synth = window.speechSynthesis as SpeechSynthesis | undefined;
  if (!synth) {
    toast.error("Read aloud isn't supported in this browser");
    return;
  }
  if (synth.speaking) {
    synth.cancel();
    return;
  }
  const text = (await pageText(pdf, pageIndex)).runs
    .map((r) => r.str)
    .join(" ")
    .trim();
  if (!text) {
    toast("This page has no text to read (it may be a scan; OCR arrives later).");
    return;
  }
  synth.speak(new SpeechSynthesisUtterance(text));
}
