import { useQueryClient } from "@tanstack/react-query";
import { Check, MessageSquarePlus, RotateCcw, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

import { IconButton } from "../viewer/IconButton";
import { useViewer } from "../viewer/store";
import { createThread, deleteComment, reply, setResolved, useThreads } from "./api";
import { MentionInput } from "./MentionInput";
import { segments } from "./mentions";
import { useAnnotationEditor } from "./store";
import type { CommentOut, ThreadOut } from "./types";

type Filter = "open" | "resolved" | "all";

function Body({ text }: { text: string }) {
  return (
    <p className="text-sm break-words whitespace-pre-wrap">
      {segments(text).map((s, i) =>
        "mention" in s ? (
          <span key={i} className="text-primary bg-primary/10 rounded px-0.5 font-medium">
            @{s.mention.name}
          </span>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  );
}

function Comment({
  c,
  documentId,
  canDelete,
}: {
  c: CommentOut;
  documentId: string;
  canDelete: boolean;
}) {
  const qc = useQueryClient();
  const attempt = useAnnotationEditor((s) => s.attempt);
  return (
    <li className="group">
      <div className="flex items-baseline gap-2 text-xs">
        <span className="font-medium">{c.author.name}</span>
        <time className="text-muted-foreground" dateTime={c.created_at}>
          {timeAgo(c.created_at)}
          {c.edited_at ? " · edited" : ""}
        </time>
        {canDelete && !c.deleted ? (
          <button
            type="button"
            aria-label="Delete comment"
            className="text-muted-foreground hover:text-destructive ml-auto opacity-0 group-hover:opacity-100 focus:opacity-100"
            onClick={() => void attempt(() => deleteComment(qc, documentId, c.id))}
          >
            <Trash2 className="size-3.5" />
          </button>
        ) : null}
      </div>
      {c.deleted ? (
        <p className="text-muted-foreground text-sm italic">Comment deleted</p>
      ) : (
        <Body text={c.body} />
      )}
    </li>
  );
}

function Thread({ t, documentId }: { t: ThreadOut; documentId: string }) {
  const qc = useQueryClient();
  const { me, can, attempt, select, focusThread } = useAnnotationEditor.getState();
  const focused = useAnnotationEditor((s) => s.focusThreadId === t.id);
  const goToPage = useViewer((s) => s.goToPage);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "nearest" });
  }, [focused]);

  const show = () => {
    focusThread(t.id);
    if (t.page_index !== null) goToPage(t.page_index);
    if (t.annotation_id) select(t.annotation_id);
  };

  return (
    <article
      ref={ref}
      aria-label={`Thread on ${t.page_index === null ? "the document" : `page ${String(t.page_index + 1)}`}`}
      className={cn(
        "border-border rounded-lg border p-3",
        focused && "ring-primary ring-2",
        t.resolved_at && "opacity-70",
      )}
    >
      <header className="mb-2 flex items-center gap-2">
        <button
          type="button"
          className="text-muted-foreground text-xs hover:underline"
          onClick={show}
        >
          {t.page_index === null ? "Document" : `Page ${String(t.page_index + 1)}`}
          {t.annotation_id ? " · on annotation" : ""}
        </button>
        {can.comment ? (
          <IconButton
            className="ml-auto"
            label={t.resolved_at ? "Reopen thread" : "Resolve thread"}
            onClick={() => void attempt(() => setResolved(qc, documentId, t.id, !t.resolved_at))}
          >
            {t.resolved_at ? <RotateCcw /> : <Check />}
          </IconButton>
        ) : null}
      </header>
      <ul className="space-y-2">
        {t.comments.map((c) => (
          <Comment
            key={c.id}
            c={c}
            documentId={documentId}
            canDelete={c.author.id === me || can.editOthers}
          />
        ))}
      </ul>
      {can.comment ? (
        <div className="mt-2">
          <MentionInput
            documentId={documentId}
            placeholder="Reply…"
            submitLabel="Reply"
            onSubmit={(body) => attempt(() => reply(qc, documentId, t.id, body))}
          />
        </div>
      ) : null}
    </article>
  );
}

/** Right-hand comments panel (spec §12 right rail): threads, replies, @mentions, resolve. */
export function CommentsPanel({ documentId }: { documentId: string }) {
  const qc = useQueryClient();
  const threads = useThreads(documentId, true);
  const [filter, setFilter] = useState<Filter>("open");
  const compose = useAnnotationEditor((s) => s.compose);
  const can = useAnnotationEditor((s) => s.can);
  const { openComments, attempt, focusThread } = useAnnotationEditor.getState();
  const currentPage = useViewer((s) => s.currentPage);

  const visible = useMemo(
    () =>
      (threads.data ?? [])
        .filter((t) =>
          filter === "all" ? true : filter === "open" ? !t.resolved_at : t.resolved_at,
        )
        .sort((a, b) => (a.page_index ?? -1) - (b.page_index ?? -1)),
    [threads.data, filter],
  );

  return (
    <aside
      aria-label="Comments"
      className="border-border bg-background flex w-80 shrink-0 flex-col border-l"
    >
      <header className="border-border flex items-center gap-1 border-b px-3 py-2">
        <h2 className="text-sm font-semibold">Comments</h2>
        {can.comment ? (
          <IconButton
            className="ml-auto"
            label={`Comment on page ${String(currentPage + 1)}`}
            onClick={() => openComments(true, { pageIndex: currentPage })}
          >
            <MessageSquarePlus />
          </IconButton>
        ) : null}
        <IconButton
          className={can.comment ? "" : "ml-auto"}
          label="Close comments"
          onClick={() => openComments(false)}
        >
          <X />
        </IconButton>
      </header>
      <div role="tablist" aria-label="Thread filter" className="flex gap-1 px-3 pt-2">
        {(["open", "resolved", "all"] as const).map((f) => (
          <Button
            key={f}
            role="tab"
            aria-selected={filter === f}
            size="sm"
            variant={filter === f ? "secondary" : "ghost"}
            className="capitalize"
            onClick={() => setFilter(f)}
          >
            {f}
          </Button>
        ))}
      </div>
      {compose ? (
        <div className="border-border m-3 rounded-lg border p-3">
          <p className="text-muted-foreground mb-2 text-xs">
            New comment on page {compose.pageIndex + 1}
            {"annotationId" in compose ? " (annotation)" : ""}
          </p>
          <MentionInput
            documentId={documentId}
            placeholder="Add a comment… use @ to mention"
            submitLabel="Comment"
            autoFocus
            onCancel={() => openComments(true, null)}
            onSubmit={async (body) => {
              let threadId: string | null = null;
              const ok = await attempt(async () => {
                const t = await createThread(qc, documentId, {
                  ...("annotationId" in compose
                    ? { annotation_id: compose.annotationId }
                    : { page_index: compose.pageIndex }),
                  body,
                });
                threadId = t.id;
              });
              if (ok) {
                openComments(true, null);
                setFilter("open");
                focusThread(threadId);
              }
              return ok;
            }}
          />
        </div>
      ) : null}
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        {threads.isPending ? (
          <Spinner label="Loading comments" />
        ) : threads.isError ? (
          <ErrorState
            message="Comments couldn't be loaded"
            onRetry={() => void threads.refetch()}
          />
        ) : visible.length === 0 ? (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {filter === "resolved" ? "No resolved threads." : "No comments yet."}
          </p>
        ) : (
          visible.map((t) => <Thread key={t.id} t={t} documentId={documentId} />)
        )}
      </div>
    </aside>
  );
}
