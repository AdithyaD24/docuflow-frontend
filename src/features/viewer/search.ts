/**
 * In-document search over PDF.js text content (spec §13: Ctrl+F is client side).
 * Matching is pure and unit-tested; it returns hit rectangles in PDF points so the overlay
 * draws them with the same transform as annotations.
 */
import type { Rect } from "@/lib/pdfCoords";

/** The subset of a PDF.js `TextItem` we need. */
export interface TextRun {
  str: string;
  /** Text matrix [a, b, c, d, e, f] in PDF user space. */
  transform: readonly number[];
  width: number;
  height: number;
  hasEOL?: boolean;
}

export interface SearchHit {
  pageIndex: number;
  /** Index of the hit within its page. */
  ordinal: number;
  rects: Rect[];
}

export interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

/** Fold for matching: Unicode NFKC, optional case folding, collapse whitespace. */
export function normalizeText(text: string, caseSensitive = false): string {
  const n = text.normalize("NFKC").replace(/\s+/g, " ");
  return caseSensitive ? n : n.toLocaleLowerCase();
}

interface Segment {
  run: number;
  start: number;
  end: number;
}

/**
 * Concatenate runs into one searchable string. A space joins runs (PDF text often splits words
 * into separate runs at line ends), and an index maps every character back to its run.
 */
function buildIndex(runs: readonly TextRun[], caseSensitive: boolean) {
  let text = "";
  const segments: Segment[] = [];
  runs.forEach((run, i) => {
    const s = normalizeText(run.str, caseSensitive);
    if (!s) return;
    if (text && !text.endsWith(" ") && !s.startsWith(" ")) text += " ";
    segments.push({ run: i, start: text.length, end: text.length + s.length });
    text += s;
  });
  return { text, segments };
}

const WORD = /[\p{L}\p{N}_]/u;

function isWordBoundary(text: string, start: number, end: number): boolean {
  const before = start > 0 ? text[start - 1] : undefined;
  const after = end < text.length ? text[end] : undefined;
  return !(before && WORD.test(before)) && !(after && WORD.test(after));
}

/** Rectangle covering characters [from, to) of a run, in PDF points. */
export function runRect(run: TextRun, from: number, to: number): Rect {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = run.transform;
  const len = Math.max(1, run.str.length);
  const fontHeight = run.height || Math.hypot(c, d) || 10;
  const angle = Math.atan2(b, a);
  const x0 = (run.width * from) / len;
  const x1 = (run.width * to) / len;
  // Text-space box from just below the baseline to the ascender, rotated with the run.
  const descent = fontHeight * 0.2;
  const corners: [number, number][] = [
    [x0, -descent],
    [x1, -descent],
    [x1, fontHeight - descent],
    [x0, fontHeight - descent],
  ];
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const pts = corners.map(([x, y]) => [e + x * cos - y * sin, f + x * sin + y * cos] as const);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function findInPage(
  pageIndex: number,
  runs: readonly TextRun[],
  query: string,
  options: SearchOptions = {},
): SearchHit[] {
  const needle = normalizeText(query, options.caseSensitive).trim();
  if (!needle) return [];
  const { text, segments } = buildIndex(runs, options.caseSensitive ?? false);
  const hits: SearchHit[] = [];
  let from = 0;
  for (;;) {
    const start = text.indexOf(needle, from);
    if (start < 0) break;
    const end = start + needle.length;
    from = start + 1;
    if (options.wholeWord && !isWordBoundary(text, start, end)) continue;
    const rects: Rect[] = [];
    for (const seg of segments) {
      if (seg.end <= start || seg.start >= end) continue;
      const run = runs[seg.run];
      if (!run) continue;
      // Positions within the normalized run text approximate positions in the raw string.
      const a = Math.max(start, seg.start) - seg.start;
      const b = Math.min(end, seg.end) - seg.start;
      const scale = run.str.length / Math.max(1, seg.end - seg.start);
      rects.push(runRect(run, a * scale, b * scale));
    }
    hits.push({ pageIndex, ordinal: hits.length, rects });
  }
  return hits;
}

/** Flat index of a (page, ordinal) hit across the whole result list. */
export function hitPosition(
  hits: readonly SearchHit[],
  pageIndex: number,
  ordinal: number,
): number {
  return hits.findIndex((h) => h.pageIndex === pageIndex && h.ordinal === ordinal);
}
