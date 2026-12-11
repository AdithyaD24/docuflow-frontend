import type { PDFDocumentProxy } from "pdfjs-dist";

import type { Rect } from "@/lib/pdfCoords";

import type { TextRun } from "./search";

export interface PageText {
  runs: TextRun[];
  view: Rect;
  rotate: number;
}

const cache = new WeakMap<PDFDocumentProxy, Map<number, Promise<PageText>>>();

async function load(pdf: PDFDocumentProxy, index: number): Promise<PageText> {
  const page = await pdf.getPage(index + 1);
  const content = await page.getTextContent();
  const runs: TextRun[] = content.items.flatMap((item) => ("str" in item ? [item] : []));
  return { runs, view: page.view as unknown as Rect, rotate: page.rotate };
}

/** Text runs of a page (0-based), cached per document for repeated searches. */
export function pageText(pdf: PDFDocumentProxy, index: number): Promise<PageText> {
  let perDoc = cache.get(pdf);
  if (!perDoc) {
    perDoc = new Map();
    cache.set(pdf, perDoc);
  }
  const existing = perDoc.get(index);
  if (existing) return existing;
  const entry = load(pdf, index);
  const map = perDoc;
  entry.catch(() => map.delete(index));
  map.set(index, entry);
  return entry;
}
