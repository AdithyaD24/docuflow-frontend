/**
 * AI assistant API (backend Phase 9). Everything is optional: `useAiStatus().data.enabled`
 * is false when the server runs without AI, and the UI then hides or disables AI controls.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import { API_ORIGIN, api, authFetch, unwrap } from "@/lib/api";
import { ApiError, isProblem } from "@/lib/problem";

import { waitForJob, type Job } from "../jobs/waitForJob";
import { useRealtime } from "../realtime/hooks";
import { parseSse } from "./sse";

export const aiKeys = {
  status: ["ai", "status"] as const,
  conversations: (documentId: string) => ["ai", "conversations", documentId] as const,
  messages: (conversationId: string) => ["ai", "messages", conversationId] as const,
};

const fetchStatus = () => unwrap(api.GET("/api/v1/ai/status"));
export type AiStatus = Awaited<ReturnType<typeof fetchStatus>>;

export function useAiStatus(enabled = true) {
  return useQuery({ queryKey: aiKeys.status, queryFn: fetchStatus, enabled, staleTime: 60_000 });
}

const fetchConversations = (documentId: string) =>
  unwrap(
    api.GET("/api/v1/documents/{document_id}/ai/conversations", {
      params: { path: { document_id: documentId } },
    }),
  );
export type Conversation = Awaited<ReturnType<typeof fetchConversations>>[number];

export function useConversations(documentId: string, enabled: boolean) {
  return useQuery({
    queryKey: aiKeys.conversations(documentId),
    enabled,
    queryFn: () => fetchConversations(documentId),
  });
}

const fetchMessages = (conversationId: string) =>
  unwrap(
    api.GET("/api/v1/ai/conversations/{conversation_id}/messages", {
      params: { path: { conversation_id: conversationId } },
    }),
  );
export type Message = Awaited<ReturnType<typeof fetchMessages>>[number];

export function useMessages(conversationId: string | null) {
  return useQuery({
    queryKey: aiKeys.messages(conversationId ?? ""),
    enabled: conversationId !== null,
    queryFn: () => fetchMessages(conversationId ?? ""),
  });
}

export function startConversation(documentId: string) {
  return unwrap(
    api.POST("/api/v1/documents/{document_id}/ai/conversations", {
      params: { path: { document_id: documentId } },
      body: {},
    }),
  );
}

export function deleteConversation(conversationId: string) {
  return unwrap(
    api.DELETE("/api/v1/ai/conversations/{conversation_id}", {
      params: { path: { conversation_id: conversationId } },
    }),
  );
}

/** An `error` event on the answer stream, or a stream that ended early. */
export class AiStreamError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AiStreamError";
  }
}

export interface AnswerHandlers {
  onQuestion?: (message: Message) => void;
  onStatus?: (state: string) => void;
  onDelta?: (text: string) => void;
  onDone: (message: Message) => void;
}

function payload(data: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(data);
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Ask a question and follow its answer as it streams (SSE over a POST, read with fetch).
 * Resolves after `done`; rejects with an `ApiError` (before streaming) or `AiStreamError`.
 */
export async function askQuestion(
  conversationId: string,
  content: string,
  handlers: AnswerHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const url = `${API_ORIGIN || window.location.origin}/api/v1/ai/conversations/${encodeURIComponent(conversationId)}/messages`;
  const response = await authFetch(
    new Request(url, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ content }),
      signal,
    }),
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new ApiError(response.status, isProblem(body) ? body : null, response.statusText);
  }
  if (!response.body) throw new AiStreamError("stream_unavailable", "Streaming isn't available");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const parsed = parseSse(buffer + value);
    buffer = parsed.rest;
    for (const { event, data } of parsed.events) {
      const body = payload(data);
      if (event === "question") handlers.onQuestion?.(body.message as Message);
      else if (event === "status") handlers.onStatus?.(text(body.state, ""));
      else if (event === "delta") handlers.onDelta?.(text(body.text, ""));
      else if (event === "done") {
        handlers.onDone(body.message as Message);
        return;
      } else if (event === "error") {
        throw new AiStreamError(
          text(body.code, "ai_failed"),
          text(body.detail, "The answer failed"),
        );
      }
    }
  }
  throw new AiStreamError(
    "stream_ended",
    "The connection dropped. The answer may still appear when you reopen the chat.",
  );
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

/** An openapi-fetch call that starts an AI job (202 `{job_id, cached}`). */
type Begin = () => Promise<{
  data?: { job_id: string; cached: boolean };
  error?: unknown;
  response: Response;
}>;

export type AiJobState =
  | { status: "idle" }
  | { status: "running"; progress: number }
  | { status: "done"; job: Job }
  | { status: "error"; error: unknown };

/** Start an AI job and follow it (realtime events with polling fallback). */
export function useAiJob() {
  const client = useRealtime();
  const [state, setState] = useState<AiJobState>({ status: "idle" });
  const run = useRef(0);
  const start = useCallback(
    async (begin: Begin) => {
      const mine = ++run.current;
      const update = (s: AiJobState) => {
        if (run.current === mine) setState(s);
      };
      update({ status: "running", progress: 0 });
      try {
        const { job_id: jobId } = await unwrap(begin());
        const job = await waitForJob(jobId, {
          events: client,
          fetchJob: (id) =>
            unwrap(api.GET("/api/v1/jobs/{job_id}", { params: { path: { job_id: id } } })),
          onProgress: (progress) => update({ status: "running", progress }),
        });
        if (job.status === "succeeded") update({ status: "done", job });
        else update({ status: "error", error: new Error(job.error ?? "The AI request failed") });
      } catch (error) {
        update({ status: "error", error });
      }
    },
    [client],
  );
  const reset = useCallback(() => {
    run.current++;
    setState({ status: "idle" });
  }, []);
  return { state, start, reset };
}
