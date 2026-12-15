import { Activity as ActivityIcon, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { timeAgo } from "@/lib/format";
import { errorMessage } from "@/lib/problem";

import { describeActivity, useDocumentActivity } from "./api";
import { useActivityUi } from "./store";

export function ActivityPanelToggle({ disabled }: { disabled: boolean }) {
  const setOpen = useActivityUi((s) => s.setOpen);
  return (
    <DropdownMenuItem disabled={disabled} onSelect={() => setOpen(true)}>
      <ActivityIcon /> Activity
    </DropdownMenuItem>
  );
}

/** Who did what to this document (editors and owners; backend audit log). */
export function ActivityPanel({ documentId }: { documentId: string }) {
  const setOpen = useActivityUi((s) => s.setOpen);
  const feed = useDocumentActivity(documentId);
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <aside
      aria-label="Activity"
      className="border-border bg-background flex w-80 shrink-0 flex-col border-l"
    >
      <div className="flex items-center gap-2 border-b px-4 py-2">
        <ActivityIcon className="size-4" aria-hidden />
        <h2 className="text-sm font-semibold">Activity</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Close activity"
          onClick={() => setOpen(false)}
        >
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {feed.isPending ? (
          <div className="flex justify-center p-6">
            <Spinner label="Loading activity" />
          </div>
        ) : feed.isError ? (
          <ErrorState message={errorMessage(feed.error)} onRetry={() => void feed.refetch()} />
        ) : items.length === 0 ? (
          <p className="text-muted-foreground p-6 text-center text-sm">No activity yet.</p>
        ) : (
          <ol className="divide-y">
            {items.map((a) => (
              <li key={a.id} className="space-y-0.5 px-4 py-2.5 text-sm">
                <p>
                  <span className="font-medium">{a.actor?.name ?? "Someone with a link"}</span>{" "}
                  {describeActivity(a)}
                </p>
                <time className="text-muted-foreground text-xs" dateTime={a.created_at}>
                  {timeAgo(a.created_at)}
                </time>
              </li>
            ))}
          </ol>
        )}
        {feed.hasNextPage ? (
          <div className="flex justify-center p-3">
            <Button
              variant="outline"
              size="sm"
              disabled={feed.isFetchingNextPage}
              onClick={() => void feed.fetchNextPage()}
            >
              Load more
            </Button>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
