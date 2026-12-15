/**
 * Citation markers in chat answers. The backend stores, for each cited page chunk, the
 * character ranges (`spans`) of the answer it supports (backend D-068); a numbered marker
 * goes at the end of each span. Text is never parsed as HTML.
 */

export interface Citation {
  page: number;
  chunk_id: string;
  snippet: string;
  spans?: number[][];
}

export type AnswerPart = { kind: "text"; text: string } | { kind: "cite"; index: number };

/** Split `content` into text and citation markers (1-based `index` into `citations`). */
export function answerParts(content: string, citations: readonly Citation[]): AnswerPart[] {
  const marks = new Map<number, number[]>();
  citations.forEach((c, i) => {
    for (const [, end] of c.spans ?? []) {
      if (end === undefined) continue;
      const at = Math.max(0, Math.min(content.length, end));
      const list = marks.get(at) ?? [];
      if (!list.includes(i + 1)) list.push(i + 1);
      marks.set(at, list);
    }
  });
  const parts: AnswerPart[] = [];
  let from = 0;
  for (const at of [...marks.keys()].sort((a, b) => a - b)) {
    // A marker goes after trailing spaces of its span, next to the words it supports.
    let cut = at;
    while (cut > from && content[cut - 1] === " ") cut--;
    if (cut > from) parts.push({ kind: "text", text: content.slice(from, cut) });
    for (const index of (marks.get(at) ?? []).sort((a, b) => a - b)) {
      parts.push({ kind: "cite", index });
    }
    from = cut;
  }
  if (from < content.length) parts.push({ kind: "text", text: content.slice(from) });
  return parts;
}

/** Shorten a snippet for the viewer's Find box: the first few words find the passage. */
export function findText(snippet: string, words = 6): string {
  return snippet.split(/\s+/).filter(Boolean).slice(0, words).join(" ");
}
