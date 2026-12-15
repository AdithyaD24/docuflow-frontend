import { FileText } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/problem";

import { useAiJob } from "./api";
import { summaryOf } from "./results";

type Length = "short" | "detailed";

export function SummaryTab({ documentId }: { documentId: string }) {
  const { state, start } = useAiJob();
  const [length, setLength] = useState<Length>("short");
  const run = () =>
    void start(() =>
      api.POST("/api/v1/documents/{document_id}/ai/summary", {
        params: { path: { document_id: documentId } },
        body: { length },
      }),
    );
  const summary = state.status === "done" ? summaryOf(state.job.result) : null;
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
      <fieldset className="flex items-center gap-3 text-sm">
        <legend className="sr-only">Summary length</legend>
        {(["short", "detailed"] as const).map((l) => (
          <label key={l} className="flex items-center gap-1.5">
            <input
              type="radio"
              name="summary-length"
              value={l}
              checked={length === l}
              onChange={() => setLength(l)}
            />
            {l === "short" ? "Short" : "Detailed"}
          </label>
        ))}
        <Button size="sm" className="ml-auto" disabled={state.status === "running"} onClick={run}>
          <FileText /> Summarize
        </Button>
      </fieldset>
      {state.status === "running" ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <Spinner className="size-4" label="Summarizing" /> Summarizing…{" "}
          {state.progress ? `${String(state.progress)}%` : ""}
        </p>
      ) : state.status === "error" ? (
        <ErrorState title="Couldn't summarize" message={errorMessage(state.error)} onRetry={run} />
      ) : summary ? (
        <article aria-label="Summary" className="space-y-2">
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{summary.text}</p>
          {summary.truncated ? (
            <p className="text-muted-foreground text-xs">
              This document is long: the summary covers its first{" "}
              {summary.pagesCovered ? `${String(summary.pagesCovered)} pages` : "part"}.
            </p>
          ) : null}
        </article>
      ) : state.status === "idle" ? (
        <p className="text-muted-foreground text-sm">
          Get the gist of this document. Summaries are saved, so asking again is instant.
        </p>
      ) : (
        <p className="text-muted-foreground text-sm">No summary came back.</p>
      )}
    </div>
  );
}
