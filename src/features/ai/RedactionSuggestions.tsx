import { ScanSearch } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/problem";

import { useAnnotationEditor } from "../annotations/store";
import { IconButton } from "../viewer/IconButton";
import { useAiJob, useAiStatus } from "./api";
import { CATEGORY_LABELS, suggestionsOf, type Suggestion } from "./results";

/**
 * "Suggest redactions": AI finds personal data, the user picks what to mark. Picked items
 * become ordinary redaction marks (still reviewable and removable); nothing is applied until
 * the user runs "Apply redactions" (spec §10).
 */
export function SuggestRedactions({
  documentId,
  disabled,
}: {
  documentId: string;
  disabled: boolean;
}) {
  const status = useAiStatus();
  const [open, setOpen] = useState(false);
  if (!status.data?.enabled) return null;
  return (
    <>
      <IconButton
        label={disabled ? "Suggest redactions (editors only)" : "Suggest redactions with AI"}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <ScanSearch />
      </IconButton>
      {open ? <SuggestionsDialog documentId={documentId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function key(s: Suggestion): string {
  return `${String(s.pageIndex)}:${s.text}`;
}

function SuggestionsDialog({ documentId, onClose }: { documentId: string; onClose: () => void }) {
  const { state, start } = useAiJob();
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const run = () =>
    void start(() =>
      api.POST("/api/v1/documents/{document_id}/ai/redaction-suggestions", {
        params: { path: { document_id: documentId } },
      }),
    );
  useEffect(run, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on open

  const suggestions = state.status === "done" ? suggestionsOf(state.job.result) : [];
  const chosen = picked ?? new Set(suggestions.map(key));
  const toggle = (k: string) => {
    const next = new Set(chosen);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setPicked(next);
  };

  async function mark() {
    const { ops, attempt } = useAnnotationEditor.getState();
    if (!ops) return;
    const items = suggestions.filter((s) => chosen.has(key(s)));
    let marked = 0;
    for (const s of items) {
      const ok = await attempt(() =>
        ops.create({
          id: crypto.randomUUID(),
          page_index: s.pageIndex,
          type: "redaction",
          geometry: { rects: s.rects },
          style: { color: "#000000" },
          content: null,
        }),
      );
      if (ok) marked++;
    }
    toast.success(
      `Marked ${String(marked)} for redaction. Review the marks, then use Apply redactions.`,
    );
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Suggested redactions"
      description="Personal data the assistant found. Pick what to mark; nothing is removed until you apply redactions."
      className="w-[min(92vw,34rem)]"
    >
      {state.status === "running" || state.status === "idle" ? (
        <p className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
          <Spinner className="size-4" label="Looking for personal data" /> Looking for personal
          data…
        </p>
      ) : state.status === "error" ? (
        <ErrorState
          title="Couldn't check the document"
          message={errorMessage(state.error)}
          onRetry={run}
        />
      ) : suggestions.length === 0 ? (
        <p className="text-muted-foreground py-6 text-center text-sm">No personal data found.</p>
      ) : (
        <>
          <ul className="max-h-80 divide-y overflow-y-auto" aria-label="Suggestions">
            {suggestions.map((s) => (
              <li key={key(s)}>
                <label className="flex items-start gap-2 py-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={chosen.has(key(s))}
                    onChange={() => toggle(key(s))}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium break-all">{s.text}</span>
                    <span className="text-muted-foreground block text-xs">
                      {CATEGORY_LABELS[s.category] ?? s.category} · page {s.pageIndex + 1}
                      {s.reason ? ` · ${s.reason}` : ""}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={chosen.size === 0} onClick={() => void mark()}>
              Mark {chosen.size} for redaction
            </Button>
          </div>
        </>
      )}
    </Dialog>
  );
}
