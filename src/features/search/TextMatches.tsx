import { FileText } from "lucide-react";
import { Link } from "react-router-dom";

import { Spinner } from "@/components/ui/feedback";
import { errorMessage } from "@/lib/problem";

import { findTerm, segments, useGlobalSearch, type PageHit } from "./api";

function Snippet({ hit }: { hit: PageHit }) {
  return (
    <p className="text-muted-foreground line-clamp-2 text-xs">
      {segments(hit.snippet, hit.highlights).map((s, i) =>
        s.match ? (
          <mark key={i} className="bg-highlight text-foreground rounded-sm px-0.5">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  );
}

/** "Found inside documents": page hits for the dashboard search box (OCR'd scans included). */
export function TextMatches({ q, workspaceId }: { q: string; workspaceId: string | null }) {
  const search = useGlobalSearch(q, workspaceId);
  if (q.trim().length < 2) return null;
  const pages = search.data?.pages ?? [];
  return (
    <section aria-label="Matches inside documents" className="px-6 pb-4">
      <h2 className="text-muted-foreground mb-2 flex items-center gap-2 text-xs font-semibold uppercase">
        Inside documents
        {search.isFetching ? <Spinner className="size-3" label="Searching text" /> : null}
      </h2>
      {search.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {errorMessage(search.error)}
        </p>
      ) : search.isPending ? null : pages.length === 0 ? (
        <p className="text-muted-foreground text-sm">No pages mention “{q.trim()}”.</p>
      ) : (
        <ul className="divide-border border-border divide-y rounded-md border">
          {pages.map((hit) => (
            <li key={`${hit.document_id}:${String(hit.page_number)}`}>
              <Link
                to={`/d/${hit.document_id}?page=${String(hit.page_number)}&find=${encodeURIComponent(findTerm(q))}`}
                className="hover:bg-muted flex gap-3 px-3 py-2"
              >
                <FileText className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="min-w-0 space-y-0.5">
                  <span className="block truncate text-sm font-medium">
                    {hit.document_name}{" "}
                    <span className="text-muted-foreground font-normal">
                      · page {hit.page_number}
                    </span>
                  </span>
                  <Snippet hit={hit} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
