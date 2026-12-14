import { Download, History, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { formatBytes, timeAgo } from "@/lib/format";
import { errorMessage } from "@/lib/problem";

import { downloadDocument } from "../documents/queries";
import type { DocumentDetail } from "../documents/types";
import { start, useJobRunner, useVersions, versionOf } from "./api";
import { usePageOpsUi } from "./store";

/** Version history (spec §7): every page operation is a version; restore makes a new one. */
export function VersionsPanel({ doc }: { doc: DocumentDetail }) {
  const versions = useVersions(doc.id);
  const close = usePageOpsUi((s) => s.setVersionsOpen);
  const run = useJobRunner();
  const current = doc.current_version?.version_number;
  const canEdit = doc.my_permission === "editor" || doc.my_permission === "owner";

  return (
    <aside
      aria-label="Version history"
      className="border-border bg-background flex w-80 shrink-0 flex-col border-l"
    >
      <div className="flex items-center gap-2 border-b px-4 py-2">
        <History className="size-4" aria-hidden />
        <h2 className="text-sm font-semibold">Version history</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Close version history"
          onClick={() => close(false)}
        >
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {versions.isPending ? (
          <div className="flex justify-center p-6">
            <Spinner label="Loading versions" />
          </div>
        ) : versions.isError ? (
          <ErrorState
            message={errorMessage(versions.error)}
            onRetry={() => void versions.refetch()}
          />
        ) : (
          <ol className="divide-y">
            {versions.data.map((v) => {
              const isCurrent = v.version_number === current;
              return (
                <li key={v.id} className="space-y-1 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">Version {v.version_number}</span>
                    {isCurrent ? (
                      <span className="bg-primary/10 text-primary rounded px-1.5 py-0.5 text-[10px] font-medium">
                        Current
                      </span>
                    ) : null}
                    <span className="text-muted-foreground ml-auto text-xs">
                      {timeAgo(v.created_at)}
                    </span>
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {v.change_summary ?? "—"} · {v.page_count ?? "?"} pages ·{" "}
                    {formatBytes(v.size_bytes)}
                  </p>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Download version ${String(v.version_number)}`}
                      onClick={() =>
                        downloadDocument(doc.id, v.version_number).catch((e: unknown) =>
                          toast.error(errorMessage(e)),
                        )
                      }
                    >
                      <Download /> Download
                    </Button>
                    {!isCurrent && canEdit ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Restore version ${String(v.version_number)}`}
                        onClick={() =>
                          void run(() => start.restore(doc.id, v.version_number), {
                            label: `Restoring version ${String(v.version_number)}`,
                            success: (j) => `Restored as version ${versionOf(j)}`,
                            documentId: doc.id,
                          })
                        }
                      >
                        <RotateCcw /> Restore
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </aside>
  );
}
