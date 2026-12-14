/**
 * Keeps a document's cached annotations in step with the server (backend spec §9, D-043):
 * live events from the gateway, and `?since=` deltas after a reconnect or a `resync`.
 *
 * Merging is by id and `rev`: a change is applied only if it is newer than what the cache
 * holds, so our own echoes, duplicates from the 5 s resync overlap and out-of-order events
 * are all harmless.
 */
import type { QueryClient } from "@tanstack/react-query";

import { api, unwrap } from "@/lib/api";

import { annotationKeys, fromServer, lastSynced } from "../annotations/api";
import type { Annotation, AnnotationOut } from "../annotations/types";

export interface Tombstone {
  id: string;
  rev?: number;
}

/** Apply server-side versions (live or resynced); tombstones remove. Returns the same array
 * when nothing changed, so React Query keeps its referential equality. */
export function mergeAnnotations(
  items: readonly Annotation[],
  changes: readonly (Annotation | (Tombstone & { deleted: true }))[],
): Annotation[] {
  const out = [...items];
  let changed = false;
  for (const change of changes) {
    const index = out.findIndex((a) => a.id === change.id);
    const current = index >= 0 ? out[index] : undefined;
    if ("deleted" in change || change.deleted_at) {
      if (!current) continue;
      if (change.rev !== undefined && current.rev > change.rev) continue; // restored since
      out.splice(index, 1);
      changed = true;
      continue;
    }
    if (current && current.rev >= change.rev && !current.pending) continue;
    if (current) out[index] = change;
    else out.push(change);
    changed = true;
  }
  return changed ? out : (items as Annotation[]);
}

export function applyAnnotationEvent(
  qc: QueryClient,
  documentId: string,
  type: string,
  data: Record<string, unknown>,
): void {
  const key = annotationKeys.list(documentId);
  if (type === "annotations.imported") {
    void qc.invalidateQueries({ queryKey: key });
    return;
  }
  if (qc.getQueryData(key) === undefined) return; // not loaded yet: the first fetch has it
  if (type === "annotation.deleted") {
    const tomb = {
      id: String(data.id),
      deleted: true as const,
      ...(typeof data.rev === "number" ? { rev: data.rev } : {}),
    };
    qc.setQueryData<Annotation[]>(key, (items) => mergeAnnotations(items ?? [], [tomb]));
    return;
  }
  if (type === "annotation.created" || type === "annotation.updated") {
    const a = fromServer(data as unknown as AnnotationOut);
    qc.setQueryData<Annotation[]>(key, (items) => mergeAnnotations(items ?? [], [a]));
  }
}

const inflight = new Map<string, Promise<void>>();

/** Fetch what changed while we weren't listening. Falls back to a full refetch. */
export function resyncAnnotations(qc: QueryClient, documentId: string): Promise<void> {
  const running = inflight.get(documentId);
  if (running) return running;
  const job = (async () => {
    const key = annotationKeys.list(documentId);
    const since = lastSynced.get(documentId);
    if (!since || qc.getQueryData(key) === undefined) {
      await qc.invalidateQueries({ queryKey: key });
      return;
    }
    try {
      const delta = await unwrap(
        api.GET("/api/v1/documents/{document_id}/annotations", {
          params: { path: { document_id: documentId }, query: { since } },
        }),
      );
      lastSynced.set(documentId, delta.synced_at);
      const changes = delta.items.map(fromServer);
      qc.setQueryData<Annotation[]>(key, (items) => mergeAnnotations(items ?? [], changes));
    } catch {
      await qc.invalidateQueries({ queryKey: key });
    }
  })().finally(() => inflight.delete(documentId));
  inflight.set(documentId, job);
  return job;
}
