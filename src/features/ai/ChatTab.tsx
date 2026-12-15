import { useQueryClient } from "@tanstack/react-query";
import { MessageSquarePlus, SendHorizontal, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { errorMessage } from "@/lib/problem";

import {
  aiKeys,
  askQuestion,
  deleteConversation,
  startConversation,
  useConversations,
  useMessages,
  type Message,
} from "./api";
import { AnswerText, SourceList } from "./AnswerText";

const NEW = "new";
const STATES: Record<string, string> = {
  searching: "Reading the document…",
  answering: "Writing…",
};

interface Live {
  question: string;
  answer: string;
  state: string;
}

export function ChatTab({ documentId }: { documentId: string }) {
  const qc = useQueryClient();
  const conversations = useConversations(documentId, true);
  const [selected, setSelected] = useState<string | null>(null);
  const conversationId =
    selected === NEW ? null : (selected ?? conversations.data?.[0]?.id ?? null);
  const messages = useMessages(conversationId);
  const [draft, setDraft] = useState("");
  const [live, setLive] = useState<Live | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    // jsdom has no scrollIntoView.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    end.current?.scrollIntoView?.({ block: "end" });
  }, [messages.data?.length, live?.answer]);

  async function send() {
    const content = draft.trim();
    if (!content || live) return;
    setError(null);
    setDraft("");
    setLive({ question: content, answer: "", state: "searching" });
    const controller = new AbortController();
    abort.current = controller;
    let id = conversationId;
    try {
      if (!id) {
        id = (await startConversation(documentId)).id;
        setSelected(id);
        void qc.invalidateQueries({ queryKey: aiKeys.conversations(documentId) });
      }
      const key = aiKeys.messages(id);
      let question: Message | null = null;
      await askQuestion(
        id,
        content,
        {
          onQuestion: (m) => (question = m),
          onStatus: (state) => setLive((l) => l && { ...l, state }),
          onDelta: (text) =>
            setLive((l) => l && { ...l, state: "answering", answer: l.answer + text }),
          onDone: (answer) =>
            qc.setQueryData<Message[]>(key, (old) => [
              ...(old ?? []),
              ...(question ? [question] : []),
              answer,
            ]),
        },
        controller.signal,
      );
      void qc.invalidateQueries({ queryKey: aiKeys.status });
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(errorMessage(e));
        setDraft((d) => d || content);
      }
    } finally {
      setLive(null);
      if (id) void qc.invalidateQueries({ queryKey: aiKeys.messages(id) });
    }
  }

  async function remove() {
    if (!conversationId) return;
    try {
      await deleteConversation(conversationId);
      setSelected(NEW);
      await qc.invalidateQueries({ queryKey: aiKeys.conversations(documentId) });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const list = messages.data ?? [];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b px-3 py-1.5">
        {conversations.data && conversations.data.length > 0 ? (
          <select
            aria-label="Conversation"
            className="border-input bg-background h-7 min-w-0 flex-1 truncate rounded border px-1 text-xs"
            value={conversationId ?? NEW}
            disabled={live !== null}
            onChange={(e) => setSelected(e.target.value)}
          >
            {conversationId === null ? <option value={NEW}>New chat</option> : null}
            {conversations.data.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title ?? "Untitled chat"}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-muted-foreground flex-1 text-xs">New chat</span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="New chat"
          disabled={live !== null}
          onClick={() => setSelected(NEW)}
        >
          <MessageSquarePlus />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Delete this chat"
          disabled={!conversationId || live !== null}
          onClick={() => void remove()}
        >
          <Trash2 />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3" aria-live="polite">
        {messages.isPending && conversationId ? (
          <div className="flex justify-center p-6">
            <Spinner label="Loading chat" />
          </div>
        ) : messages.isError ? (
          <ErrorState
            message={errorMessage(messages.error)}
            onRetry={() => void messages.refetch()}
          />
        ) : list.length === 0 && !live ? (
          <div className="text-muted-foreground flex flex-col items-center gap-2 px-4 py-10 text-center text-sm">
            <Sparkles className="size-8" aria-hidden />
            <p>Ask anything about this document. Answers cite the pages they come from.</p>
          </div>
        ) : null}
        {list.map((m) =>
          m.role === "user" ? (
            <UserBubble key={m.id} text={m.content} />
          ) : (
            <div key={m.id} className="space-y-1">
              <AnswerText content={m.content} citations={m.citations} />
              <SourceList citations={m.citations} />
            </div>
          ),
        )}
        {live ? (
          <>
            <UserBubble text={live.question} />
            <div className="space-y-1" aria-busy>
              {live.answer ? (
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{live.answer}</p>
              ) : null}
              <p className="text-muted-foreground flex items-center gap-2 text-xs">
                <Spinner className="size-3" label="Answering" />
                {STATES[live.state] ?? "Working…"}
              </p>
            </div>
          </>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <div ref={end} />
      </div>

      <form
        className="flex items-end gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea
          aria-label="Ask about this document"
          placeholder="Ask about this document…"
          rows={2}
          maxLength={4000}
          className="border-input bg-background focus-visible:ring-ring min-h-9 flex-1 resize-none rounded-md border px-2 py-1.5 text-sm outline-none focus-visible:ring-2"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <Button
          type="submit"
          size="icon"
          aria-label="Send"
          disabled={!draft.trim() || live !== null}
        >
          <SendHorizontal />
        </Button>
      </form>
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <p className="bg-primary text-primary-foreground ml-8 rounded-lg px-3 py-2 text-sm whitespace-pre-wrap">
      {text}
    </p>
  );
}
