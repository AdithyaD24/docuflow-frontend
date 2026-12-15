import { Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { errorMessage } from "@/lib/problem";
import { cn } from "@/lib/utils";

import type { DocumentDetail } from "../documents/types";
import { useAiStatus } from "./api";
import { ChatTab } from "./ChatTab";
import { ExtractTab } from "./ExtractTab";
import { useAiPanel, type AiTab } from "./store";
import { SummaryTab } from "./SummaryTab";

const TABS: { id: AiTab; label: string }[] = [
  { id: "chat", label: "Chat" },
  { id: "summary", label: "Summary" },
  { id: "extract", label: "Extract" },
];

/** The AI assistant (spec §12 right rail): chat with citations, summary, field extraction. */
export function AiPanel({ doc }: { doc: DocumentDetail }) {
  const tab = useAiPanel((s) => s.tab);
  const show = useAiPanel((s) => s.show);
  const close = useAiPanel((s) => s.close);
  const status = useAiStatus();
  return (
    <aside
      aria-label="AI assistant"
      className="border-border bg-background flex w-96 shrink-0 flex-col border-l"
    >
      <div className="flex items-center gap-2 border-b px-4 py-2">
        <Sparkles className="size-4" aria-hidden />
        <h2 className="text-sm font-semibold">AI assistant</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Close AI assistant"
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {status.isPending ? (
        <div className="flex justify-center p-6">
          <Spinner label="Loading AI status" />
        </div>
      ) : status.isError ? (
        <ErrorState message={errorMessage(status.error)} onRetry={() => void status.refetch()} />
      ) : !status.data.enabled ? (
        <Notice title="AI is turned off">
          This server runs without AI features. Everything else works as usual.
        </Notice>
      ) : doc.is_scanned ? (
        <Notice title="This document is a scan">
          Make it searchable first (Fill &amp; Sign → Make searchable), then ask away.
        </Notice>
      ) : (
        <>
          <div role="tablist" aria-label="AI tools" className="flex border-b px-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`ai-tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`ai-panel-${t.id}`}
                className={cn(
                  "-mb-px border-b-2 px-3 py-2 text-sm",
                  tab === t.id
                    ? "border-primary text-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground border-transparent",
                )}
                onClick={() => show(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`ai-panel-${tab}`}
            aria-labelledby={`ai-tab-${tab}`}
            className="flex min-h-0 flex-1 flex-col"
          >
            {tab === "chat" ? (
              <ChatTab documentId={doc.id} />
            ) : tab === "summary" ? (
              <SummaryTab documentId={doc.id} />
            ) : (
              <ExtractTab documentId={doc.id} />
            )}
          </div>
          <p className="text-muted-foreground border-t px-4 py-1.5 text-[11px]">
            AI can make mistakes: check the cited pages. Used{" "}
            {Math.round((status.data.tokens_used / Math.max(1, status.data.tokens_limit)) * 100)}%
            of this month’s allowance.
          </p>
        </>
      )}
    </aside>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="text-muted-foreground flex flex-col items-center gap-2 px-6 py-12 text-center text-sm">
      <Sparkles className="size-8" aria-hidden />
      <h3 className="text-foreground text-base font-semibold">{title}</h3>
      <p>{children}</p>
    </div>
  );
}
