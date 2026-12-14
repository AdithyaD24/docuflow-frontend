/**
 * @mentions. The server reads `@[Name](user:<uuid>)` tokens (backend D-044). The composer shows
 * plain `@Name` while typing and converts picked people to tokens on send.
 */

const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const TOKEN = new RegExp(`@\\[([^\\]\\n]{1,200})\\]\\(user:(${UUID})\\)`, "g");

export interface Person {
  id: string;
  name: string;
}

export type Segment = { text: string } | { mention: Person };

/** Split a stored comment body into text and mention segments for rendering. */
export function segments(body: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of body.matchAll(TOKEN)) {
    const at = m.index;
    if (at > last) out.push({ text: body.slice(last, at) });
    out.push({ mention: { name: m[1] ?? "", id: m[2] ?? "" } });
    last = at + m[0].length;
  }
  if (last < body.length) out.push({ text: body.slice(last) });
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Turn `@Name` for each picked person into a token; longer names first so "Ada L" wins over
 * "Ada". Names that were deleted from the draft simply don't match. */
export function encodeMentions(draft: string, picked: readonly Person[]): string {
  const people = [...new Map(picked.map((p) => [p.id, p])).values()].sort(
    (a, b) => b.name.length - a.name.length,
  );
  let out = draft;
  for (const p of people) {
    const name = p.name.replace(/[\]\n]/g, " ");
    out = out.replace(
      new RegExp(`(^|[^\\w\\]])@${escapeRegExp(p.name)}(?![\\w])`, "g"),
      (_m, lead: string) => `${lead}@[${name}](user:${p.id})`,
    );
  }
  return out;
}

/** The `@query` being typed at the caret, if any (for the picker). */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([^\s@]{0,40})$/.exec(before);
  const query = m?.[2];
  if (query === undefined) return null;
  return { start: caret - query.length - 1, query };
}

/** Replace the `@query` at `start` with `@Name `; returns the new text and caret. */
export function insertMention(
  text: string,
  start: number,
  caret: number,
  name: string,
): { text: string; caret: number } {
  const inserted = `@${name} `;
  return {
    text: text.slice(0, start) + inserted + text.slice(caret),
    caret: start + inserted.length,
  };
}
