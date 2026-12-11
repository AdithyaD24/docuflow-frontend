import { cn } from "@/lib/utils";

import type { DocumentStatus } from "../documents/types";

const STYLES: Record<DocumentStatus, { label: string; className: string }> = {
  uploading: { label: "Uploading", className: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  scanning: { label: "Scanning", className: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  processing: { label: "Processing", className: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  ready: { label: "Ready", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  failed: { label: "Failed", className: "bg-destructive/15 text-destructive" },
  quarantined: { label: "Quarantined", className: "bg-destructive/15 text-destructive" },
};

export function StatusBadge({ status }: { status: DocumentStatus }) {
  const s = STYLES[status];
  return (
    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", s.className)}>
      {s.label}
    </span>
  );
}
