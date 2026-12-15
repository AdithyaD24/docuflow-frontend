/**
 * Page operations, versions and export (backend Phase 6). Every start sends an
 * `Idempotency-Key`, so a retried request (double click, flaky network) makes one job.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { toast } from "sonner";

import { api, unwrap } from "@/lib/api";
import { errorMessage } from "@/lib/problem";
import type { components } from "@/types/api";

import { annotationKeys } from "../annotations/api";
import { keys as documentKeys } from "../documents/queries";
import { useRealtime } from "../realtime/hooks";
import { waitForJob, type Job } from "../jobs/waitForJob";

type S = components["schemas"];
export type OrganizeEntry = S["OrganizeEntry"];
export type Version = S["VersionOut"];
type Accepted = { job_id: string };

export const versionKeys = {
  list: (documentId: string) => ["versions", documentId] as const,
};

/** Jobs this tab started: their new versions load without asking (see useDocumentRoom). */
const ownJobs = new Set<string>();
export function isOwnJob(jobId: unknown): boolean {
  return typeof jobId === "string" && ownJobs.has(jobId);
}

export function newKey(): string {
  return crypto.randomUUID();
}

const header = (key: string) => ({ "idempotency-key": key });
const path = (documentId: string) => ({ document_id: documentId });

export const start = {
  organize: (documentId: string, pages: OrganizeEntry[], key = newKey()) =>
    api.POST("/api/v1/documents/{document_id}/pages/organize", {
      params: { path: path(documentId), header: header(key) },
      body: { pages },
    }),
  extract: (documentId: string, pages: number[], key = newKey()) =>
    api.POST("/api/v1/documents/{document_id}/pages/extract", {
      params: { path: path(documentId), header: header(key) },
      body: { pages },
    }),
  insert: (
    documentId: string,
    body: { source_document_id: string; after_page: number },
    key = newKey(),
  ) =>
    api.POST("/api/v1/documents/{document_id}/pages/insert", {
      params: { path: path(documentId), header: header(key) },
      body,
    }),
  split: (documentId: string, everyN: number, key = newKey()) =>
    api.POST("/api/v1/documents/{document_id}/split", {
      params: { path: path(documentId), header: header(key) },
      body: { every_n: everyN },
    }),
  merge: (documentIds: string[], name: string, key = newKey()) =>
    api.POST("/api/v1/documents/merge", {
      params: { header: header(key) },
      body: { document_ids: documentIds, name },
    }),
  compress: (documentId: string, key = newKey()) =>
    api.POST("/api/v1/documents/{document_id}/compress", {
      params: { path: path(documentId), header: header(key) },
    }),
  restore: (documentId: string, versionNumber: number, key = newKey()) =>
    api.POST("/api/v1/documents/{document_id}/versions/{version_number}/restore", {
      params: {
        path: { document_id: documentId, version_number: versionNumber },
        header: header(key),
      },
    }),
  /** A password encrypts the copy (AES-256); it is held server side only until the job runs. */
  export: (documentId: string, flatten: boolean, password?: string, key = newKey()) =>
    api.POST("/api/v1/documents/{document_id}/export", {
      params: { path: path(documentId), header: header(key) },
      body: password ? { flatten, password } : { flatten },
    }),
  ocr: (documentId: string, language = "eng", key = newKey()) =>
    api.POST("/api/v1/documents/{document_id}/ocr", {
      params: { path: path(documentId), header: header(key) },
      body: { language },
    }),
  redact: (documentId: string, purgeHistory: boolean, key = newKey()) =>
    api.POST("/api/v1/documents/{document_id}/redact", {
      params: { path: path(documentId), header: header(key) },
      body: { purge_history: purgeHistory },
    }),
};

export function useVersions(documentId: string, enabled = true) {
  return useQuery({
    queryKey: versionKeys.list(documentId),
    enabled,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/documents/{document_id}/versions", {
          params: { path: path(documentId) },
        }),
      ),
    select: (versions) => [...versions].sort((a, b) => b.version_number - a.version_number),
  });
}

/** Save a finished export: the URL is short-lived and audited server side. */
export async function saveExport(jobId: string): Promise<void> {
  const d = await unwrap(
    api.GET("/api/v1/jobs/{job_id}/download", { params: { path: { job_id: jobId } } }),
  );
  const a = document.createElement("a");
  a.href = d.url;
  a.rel = "noopener";
  a.download = d.file_name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export interface RunOptions {
  /** Shown while the job runs, e.g. "Applying page changes". */
  label: string;
  success: string | ((job: Job) => string);
  /** The document whose caches the result changes. */
  documentId?: string;
}

/**
 * Start a job, follow it with a toast, refresh what it changed. Resolves with the finished
 * job, or null if it didn't succeed (the toast already said why).
 */
export function useJobRunner() {
  const client = useRealtime();
  const qc = useQueryClient();
  return useCallback(
    async (
      begin: () => Promise<{ data?: Accepted; error?: unknown; response: Response }>,
      options: RunOptions,
    ): Promise<Job | null> => {
      const id = toast.loading(`${options.label}…`);
      try {
        const { job_id: jobId } = await unwrap(begin());
        ownJobs.add(jobId);
        const job = await waitForJob(jobId, {
          events: client,
          fetchJob: (jid) =>
            unwrap(api.GET("/api/v1/jobs/{job_id}", { params: { path: { job_id: jid } } })),
          onProgress: (p) => toast.loading(`${options.label}… ${String(p)}%`, { id }),
        });
        const docId = options.documentId;
        if (docId) {
          void qc.invalidateQueries({ queryKey: documentKeys.document(docId) });
          void qc.invalidateQueries({ queryKey: annotationKeys.list(docId) });
          void qc.invalidateQueries({ queryKey: versionKeys.list(docId) });
        }
        void qc.invalidateQueries({ queryKey: documentKeys.allDocuments });
        if (job.status !== "succeeded") {
          toast.error(job.error ?? "The operation didn't finish", { id });
          return null;
        }
        const message =
          typeof options.success === "function" ? options.success(job) : options.success;
        toast.success(message, { id });
        return job;
      } catch (e) {
        toast.error(errorMessage(e), { id });
        return null;
      }
    },
    [client, qc],
  );
}

/** Names of documents a merge/split/extract created, from the job result. */
export function createdDocuments(job: Job): { document_id: string; name: string }[] {
  const docs = job.result?.documents;
  if (!Array.isArray(docs)) return [];
  return docs.filter(
    (d): d is { document_id: string; name: string } =>
      typeof d === "object" &&
      d !== null &&
      typeof (d as Record<string, unknown>).document_id === "string" &&
      typeof (d as Record<string, unknown>).name === "string",
  );
}

/** The version number a version-producing job made ("" if unknown). */
export function versionOf(job: Job): string {
  const n = job.result?.version_number;
  return typeof n === "number" ? String(n) : "";
}
