import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { IconButton } from "./IconButton";
import { useViewer } from "./store";

export function SearchPanel() {
  const search = useViewer((s) => s.search);
  const pageCount = useViewer((s) => s.pageCount);
  const { patchSearch, stepHit, setSearchOpen } = useViewer.getState();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const total = search.hits.length;
  const status = !search.query.trim()
    ? ""
    : search.status === "searching"
      ? `${total} found · searching ${search.scanned}/${pageCount}…`
      : total
        ? `${search.active + 1} of ${total}`
        : "No results";

  return (
    <section
      aria-label="Search in document"
      className="border-border bg-background w-72 shrink-0 border-l p-3"
    >
      <div className="flex items-center gap-1">
        <Input
          ref={input}
          type="search"
          aria-label="Find in document"
          placeholder="Find in document"
          value={search.query}
          onChange={(e) => patchSearch({ query: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") stepHit(e.shiftKey ? -1 : 1);
            if (e.key === "Escape") setSearchOpen(false);
          }}
        />
        <IconButton label="Close search" shortcut="Escape" onClick={() => setSearchOpen(false)}>
          <X />
        </IconButton>
      </div>
      <div className="mt-2 flex items-center gap-1">
        <p className="text-muted-foreground flex-1 text-xs" role="status" aria-live="polite">
          {status}
        </p>
        <IconButton
          label="Previous result"
          shortcut="Shift+Enter"
          disabled={!total}
          onClick={() => stepHit(-1)}
        >
          <ChevronUp />
        </IconButton>
        <IconButton
          label="Next result"
          shortcut="Enter"
          disabled={!total}
          onClick={() => stepHit(1)}
        >
          <ChevronDown />
        </IconButton>
      </div>
      <div className="mt-2 flex gap-3 text-xs">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={search.caseSensitive}
            onChange={(e) => patchSearch({ caseSensitive: e.target.checked })}
          />
          Match case
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={search.wholeWord}
            onChange={(e) => patchSearch({ wholeWord: e.target.checked })}
          />
          Whole words
        </label>
      </div>
      {total ? (
        <ol className="mt-3 max-h-[60vh] space-y-0.5 overflow-y-auto text-sm">
          {search.hits.slice(0, 500).map((h, i) => (
            <li key={`${h.pageIndex}-${h.ordinal}`}>
              <button
                type="button"
                className={cn(
                  "hover:bg-muted w-full rounded px-2 py-1 text-left",
                  i === search.active && "bg-primary/10 text-primary",
                )}
                onClick={() => patchSearch({ active: i })}
              >
                Page {h.pageIndex + 1} · match {h.ordinal + 1}
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
