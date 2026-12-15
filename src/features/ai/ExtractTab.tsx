import { ListChecks, Plus, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/problem";

import { useAiJob } from "./api";
import { MAX_FIELDS, fieldsProblem, type FieldDraft } from "./fields";
import { showSource } from "./nav";
import { fieldsOf } from "./results";

const START: FieldDraft[] = [{ field: "", description: "" }];

export function ExtractTab({ documentId }: { documentId: string }) {
  const { state, start } = useAiJob();
  const [fields, setFields] = useState<FieldDraft[]>(START);
  const problem = fieldsProblem(fields);
  const set = (i: number, change: Partial<FieldDraft>) =>
    setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...change } : f)));
  const run = () =>
    void start(() =>
      api.POST("/api/v1/documents/{document_id}/ai/extract", {
        params: { path: { document_id: documentId } },
        body: {
          fields: fields
            .filter((f) => f.field.trim())
            .map((f) => ({ field: f.field.trim(), description: f.description.trim() })),
        },
      }),
    );
  const results = state.status === "done" ? fieldsOf(state.job.result) : [];
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
      <p className="text-muted-foreground text-sm">
        Name the values to find, e.g. “invoice total” or “termination date”.
      </p>
      <ul className="space-y-2">
        {fields.map((f, i) => (
          <li key={i} className="flex items-start gap-1.5">
            <div className="flex-1 space-y-1">
              <Input
                aria-label={`Field ${String(i + 1)} name`}
                placeholder="Field name"
                value={f.field}
                maxLength={64}
                onChange={(e) => set(i, { field: e.target.value })}
              />
              <Input
                aria-label={`Field ${String(i + 1)} hint`}
                placeholder="Hint (optional)"
                value={f.description}
                maxLength={300}
                onChange={(e) => set(i, { description: e.target.value })}
              />
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove field ${String(i + 1)}`}
              disabled={fields.length === 1}
              onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))}
            >
              <X />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={fields.length >= MAX_FIELDS}
          onClick={() => setFields((fs) => [...fs, { field: "", description: "" }])}
        >
          <Plus /> Add field
        </Button>
        <Button
          size="sm"
          className="ml-auto"
          disabled={problem !== null || state.status === "running"}
          onClick={run}
        >
          <ListChecks /> Extract
        </Button>
      </div>
      {problem && fields.some((f) => f.field.trim()) ? (
        <p className="text-destructive text-xs">{problem}</p>
      ) : null}

      {state.status === "running" ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <Spinner className="size-4" label="Extracting" /> Extracting…
        </p>
      ) : state.status === "error" ? (
        <ErrorState title="Couldn't extract" message={errorMessage(state.error)} onRetry={run} />
      ) : state.status === "done" ? (
        <table className="w-full text-sm" aria-label="Extracted fields">
          <thead>
            <tr className="text-muted-foreground text-left text-xs">
              <th className="py-1 font-medium">Field</th>
              <th className="py-1 font-medium">Value</th>
              <th className="py-1 font-medium">
                <span className="sr-only">Page</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {results.map((r) => (
              <tr key={r.field}>
                <td className="py-1.5 pr-2 align-top font-medium">{r.field}</td>
                <td className="py-1.5 pr-2 align-top break-words">
                  {r.value ?? <span className="text-muted-foreground">Not found</span>}
                </td>
                <td className="py-1.5 text-right align-top">
                  {r.page !== null ? (
                    <button
                      type="button"
                      className="text-primary text-xs hover:underline"
                      aria-label={`${r.field}: go to page ${String(r.page)}`}
                      onClick={() =>
                        r.page !== null && showSource(r.page, r.quote ?? r.value ?? "")
                      }
                    >
                      p. {r.page}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
