/** Global search (backend Phase 8): names + page text with snippets, permission-filtered. */
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api, unwrap } from "@/lib/api";

export const searchKeys = {
  global: (q: string, workspaceId: string | null) => ["search", workspaceId, q] as const,
};

const fetchSearch = (q: string, workspaceId: string | null) =>
  unwrap(
    api.GET("/api/v1/search", {
      params: {
        query: workspaceId ? { q, workspace_id: workspaceId, limit: 20 } : { q, limit: 20 },
      },
    }),
  );

export type SearchResults = Awaited<ReturnType<typeof fetchSearch>>;
export type PageHit = SearchResults["pages"][number];

export function useGlobalSearch(q: string, workspaceId: string | null) {
  const query = q.trim();
  return useQuery({
    queryKey: searchKeys.global(query, workspaceId),
    enabled: query.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    queryFn: () => fetchSearch(query, workspaceId),
  });
}

export interface Segment {
  text: string;
  match: boolean;
}

/**
 * Split a snippet into plain and matched runs from `[start, end)` offsets. Offsets that are
 * out of range, reversed or overlapping are clipped, so bad input can't break rendering.
 */
export function segments(snippet: string, highlights: readonly (readonly number[])[]): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  const sorted = highlights
    .map(([a = 0, b = 0]) => [Math.max(0, a), Math.min(snippet.length, b)] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  for (const [a, b] of sorted) {
    const start = Math.max(a, at);
    if (b <= start) continue;
    if (start > at) out.push({ text: snippet.slice(at, start), match: false });
    out.push({ text: snippet.slice(start, b), match: true });
    at = b;
  }
  if (at < snippet.length) out.push({ text: snippet.slice(at), match: false });
  return out;
}

/** The words a person typed, for `?find=` in the viewer (quotes and operators dropped). */
export function findTerm(q: string): string {
  return q
    .replace(/["()]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(or|and)$/i.test(w) && !w.startsWith("-"))
    .join(" ");
}
