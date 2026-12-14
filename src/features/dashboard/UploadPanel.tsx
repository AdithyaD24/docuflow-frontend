import { CheckCircle2, FileUp, RotateCcw, X, XCircle } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/feedback";
import { formatBytes } from "@/lib/format";

import { onJobEvent, useUploads, type UploadItem } from "../documents/uploadStore";
import { useRealtime, useRealtimeEvent } from "../realtime/hooks";

const JOB_EVENTS = ["job.progress", "job.completed", "job.failed"];

/** Streams processing progress for uploads in flight (backend D-049, `job.watch`). */
function useWatchUploadJobs(items: readonly UploadItem[]) {
  const client = useRealtime();
  const jobs = items
    .filter((i) => i.status === "processing" && i.jobId)
    .map((i) => i.jobId ?? "")
    .sort()
    .join(",");
  useEffect(() => {
    if (!client || !jobs) return;
    const stops = jobs.split(",").map((id) => client.watchJob(id));
    return () => {
      for (const stop of stops) stop();
    };
  }, [client, jobs]);
  useRealtimeEvent(JOB_EVENTS, (msg) => {
    const id = msg.data.job_id;
    if (typeof id !== "string") return;
    const progress = typeof msg.data.progress === "number" ? msg.data.progress : undefined;
    onJobEvent(id, msg.type, progress);
  });
}

function Row({ item }: { item: UploadItem }) {
  const { retry, cancel, dismiss } = useUploads.getState();
  const pct = item.size ? Math.round((item.loaded / item.size) * 100) : 0;
  return (
    <li className="space-y-1 px-4 py-2">
      <div className="flex items-center gap-2">
        {item.status === "done" ? (
          <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
        ) : item.status === "failed" || item.status === "cancelled" ? (
          <XCircle className="text-destructive size-4" aria-hidden />
        ) : (
          <Spinner className="size-4" label={item.status} />
        )}
        <span className="min-w-0 flex-1 truncate text-sm" title={item.name}>
          {item.name}
        </span>
        {item.status === "failed" || item.status === "cancelled" ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Retry ${item.name}`}
            onClick={() => retry(item.id)}
          >
            <RotateCcw />
          </Button>
        ) : null}
        {item.status === "uploading" || item.status === "queued" ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Cancel ${item.name}`}
            onClick={() => cancel(item.id)}
          >
            <X />
          </Button>
        ) : (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Dismiss ${item.name}`}
            onClick={() => dismiss(item.id)}
          >
            <X />
          </Button>
        )}
      </div>
      {item.status === "uploading" ? (
        <div
          className="bg-muted h-1.5 overflow-hidden rounded-full"
          role="progressbar"
          aria-label={`Uploading ${item.name}`}
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="bg-primary h-full transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      <p className="text-muted-foreground text-xs">
        {item.status === "uploading" && `${formatBytes(item.loaded)} of ${formatBytes(item.size)}`}
        {item.status === "queued" && "Waiting…"}
        {item.status === "processing" &&
          (item.progress !== null
            ? `Scanning and processing… ${String(item.progress)}%`
            : "Scanning and processing…")}
        {item.status === "done" && "Ready"}
        {item.status === "cancelled" && "Cancelled"}
        {item.status === "failed" && (item.error ?? "Failed")}
      </p>
    </li>
  );
}

export function UploadPanel() {
  const items = useUploads((s) => s.items);
  const clearFinished = useUploads((s) => s.clearFinished);
  useWatchUploadJobs(items);
  if (!items.length) return null;
  const busy = items.filter((i) => ["queued", "uploading", "processing"].includes(i.status)).length;
  return (
    <section
      aria-label="Uploads"
      className="border-border bg-popover fixed right-4 bottom-4 z-40 w-80 overflow-hidden rounded-lg border shadow-xl"
    >
      <header className="border-border flex items-center gap-2 border-b px-4 py-2">
        <FileUp className="size-4" aria-hidden />
        <h2 className="flex-1 text-sm font-semibold">
          {busy ? `Uploading ${busy} file${busy === 1 ? "" : "s"}` : "Uploads"}
        </h2>
        <Button size="sm" variant="ghost" onClick={clearFinished}>
          Clear done
        </Button>
      </header>
      <ul className="divide-border max-h-72 divide-y overflow-y-auto">
        {items.map((i) => (
          <Row key={i.id} item={i} />
        ))}
      </ul>
    </section>
  );
}
