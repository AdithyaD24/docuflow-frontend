import { create } from "zustand";

import { api, unwrap } from "@/lib/api";
import { errorMessage } from "@/lib/problem";

import { planIsReusable, transfer, type TransferState } from "./upload";

export type UploadStatus = "queued" | "uploading" | "processing" | "done" | "failed" | "cancelled";

export interface UploadItem {
  id: string;
  name: string;
  size: number;
  loaded: number;
  status: UploadStatus;
  error: string | null;
  documentId: string | null;
  jobId: string | null;
  /** Server-side processing progress (0–100) pushed over the socket, if any. */
  progress: number | null;
}

interface Internal {
  file: File;
  workspaceId: string;
  folderId: string | null;
  controller: AbortController;
  transfer: TransferState | null;
  idempotencyKey: string;
}

interface UploadState {
  items: UploadItem[];
  add: (files: File[], workspaceId: string, folderId: string | null) => void;
  retry: (id: string) => void;
  cancel: (id: string) => void;
  dismiss: (id: string) => void;
  clearFinished: () => void;
}

const MAX_PARALLEL_FILES = 2;
const internals = new Map<string, Internal>();
const listeners = new Set<(documentId: string) => void>();

const wakers = new Map<string, () => void>();

/** A pushed `job.*` event: show progress, and re-check the job now instead of at the next poll. */
export function onJobEvent(jobId: string, type: string, progress?: number): void {
  if (type === "job.progress" && typeof progress === "number") {
    useUploads.setState((s) => ({
      items: s.items.map((i) => (i.jobId === jobId ? { ...i, progress } : i)),
    }));
    return;
  }
  wakers.get(jobId)?.();
}

/** Sleep `ms`, or less if the job's waker fires first. */
function nap(jobId: string, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      wakers.delete(jobId);
      resolve();
    };
    const timer = setTimeout(done, ms);
    wakers.set(jobId, done);
  });
}

/** Notified when an upload's ingest job settles (to refresh document lists). */
export function onUploadSettled(fn: (documentId: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

export const useUploads = create<UploadState>()((set, get) => {
  const patch = (id: string, change: Partial<UploadItem>) =>
    set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...change } : i)) }));

  const pump = () => {
    const active = get().items.filter((i) => i.status === "uploading").length;
    const next = get()
      .items.filter((i) => i.status === "queued")
      .slice(0, MAX_PARALLEL_FILES - active);
    for (const item of next) void run(item.id);
  };

  const pollJob = async (id: string, jobId: string, signal: AbortSignal) => {
    // Pushed events wake this loop early; polling stays as the fallback when the socket is down.
    for (let delay = 1000; !signal.aborted; delay = Math.min(delay * 1.5, 10_000)) {
      await nap(jobId, delay);
      const job = await unwrap(
        api.GET("/api/v1/jobs/{job_id}", { params: { path: { job_id: jobId } } }),
      );
      if (job.status === "succeeded") return patch(id, { status: "done" });
      if (job.status === "failed" || job.status === "cancelled") {
        const code = typeof job.result?.code === "string" ? job.result.code : null;
        return patch(id, {
          status: "failed",
          error:
            code === "malware_detected"
              ? "Blocked: the file failed the malware scan"
              : (job.error ?? "Processing failed"),
        });
      }
    }
  };

  const run = async (id: string) => {
    const ctx = internals.get(id);
    if (!ctx) return;
    patch(id, { status: "uploading", error: null });
    try {
      if (!planIsReusable(ctx.transfer)) {
        const plan = await unwrap(
          api.POST("/api/v1/documents/uploads", {
            body: {
              workspace_id: ctx.workspaceId,
              folder_id: ctx.folderId,
              name: ctx.file.name,
              size_bytes: ctx.file.size,
              content_type: "application/pdf",
            },
          }),
        );
        ctx.transfer = { plan, expiresAt: Date.now() + plan.expires_in * 1000, done: new Map() };
        ctx.idempotencyKey = crypto.randomUUID();
        patch(id, { documentId: plan.document_id });
      }
      const state = ctx.transfer;
      if (!state) throw new Error("No upload plan");
      const parts = await transfer(ctx.file, state, {
        signal: ctx.controller.signal,
        onProgress: (loaded) => patch(id, { loaded }),
      });
      const accepted = await unwrap(
        api.POST("/api/v1/documents/uploads/{document_id}/complete", {
          params: {
            path: { document_id: state.plan.document_id },
            header: { "idempotency-key": ctx.idempotencyKey },
          },
          body: parts ? { upload_id: state.plan.upload_id, parts } : {},
        }),
      );
      patch(id, { status: "processing", jobId: accepted.job_id, loaded: ctx.file.size });
      pump();
      await pollJob(id, accepted.job_id, ctx.controller.signal);
      for (const fn of listeners) fn(state.plan.document_id);
    } catch (err) {
      if (ctx.controller.signal.aborted) patch(id, { status: "cancelled", error: null });
      else patch(id, { status: "failed", error: errorMessage(err) });
    } finally {
      pump();
    }
  };

  return {
    items: [],
    add: (files, workspaceId, folderId) => {
      const added: UploadItem[] = files.map((file) => {
        const id = crypto.randomUUID();
        internals.set(id, {
          file,
          workspaceId,
          folderId,
          controller: new AbortController(),
          transfer: null,
          idempotencyKey: crypto.randomUUID(),
        });
        const valid = isPdf(file);
        return {
          id,
          name: file.name,
          size: file.size,
          loaded: 0,
          status: valid ? "queued" : "failed",
          error: valid ? null : "Only PDF files can be uploaded",
          documentId: null,
          jobId: null,
          progress: null,
        };
      });
      set((s) => ({ items: [...added, ...s.items] }));
      pump();
    },
    retry: (id) => {
      const ctx = internals.get(id);
      if (!ctx || !isPdf(ctx.file)) return;
      ctx.controller = new AbortController();
      const item = get().items.find((i) => i.id === id);
      if (item?.jobId) ctx.transfer = null; // processing failed: start over as a new document
      patch(id, { status: "queued", error: null, jobId: null, progress: null });
      pump();
    },
    cancel: (id) => {
      internals.get(id)?.controller.abort();
      patch(id, { status: "cancelled" });
    },
    dismiss: (id) => {
      internals.get(id)?.controller.abort();
      internals.delete(id);
      set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
    },
    clearFinished: () => {
      for (const i of get().items) if (i.status === "done") internals.delete(i.id);
      set((s) => ({ items: s.items.filter((i) => i.status !== "done") }));
    },
  };
});
