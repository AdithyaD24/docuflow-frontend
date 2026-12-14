/**
 * Server state for annotations and comment threads (TanStack Query) and the write operations
 * the editor uses. Writes are optimistic, and serialized per annotation so a move made while
 * the create is still in flight is sent after it, with the right `If-Match` rev.
 */
import { useQuery, type QueryClient } from "@tanstack/react-query";

import { api, unwrap } from "@/lib/api";
import { ApiError } from "@/lib/problem";

import type { Snapshot } from "./history";
import type {
  Annotation,
  AnnotationOut,
  AnnotationStyle,
  AnnotationType,
  Geometry,
  Mentionable,
  ThreadOut,
} from "./types";

export const annotationKeys = {
  list: (documentId: string) => ["annotations", documentId] as const,
  threads: (documentId: string) => ["threads", documentId] as const,
  mentionable: (documentId: string, q: string) => ["mentionable", documentId, q] as const,
};

/** Per document: the server's `synced_at` from the last full fetch or delta (for `?since=`). */
export const lastSynced = new Map<string, string>();

export function fromServer(a: AnnotationOut): Annotation {
  return { ...a, geometry: a.geometry as unknown as Geometry, style: a.style ?? {} };
}

export function useAnnotations(documentId: string, enabled: boolean) {
  return useQuery({
    queryKey: annotationKeys.list(documentId),
    enabled,
    queryFn: async () => {
      const res = await unwrap(
        api.GET("/api/v1/documents/{document_id}/annotations", {
          params: { path: { document_id: documentId } },
        }),
      );
      lastSynced.set(documentId, res.synced_at);
      return res.items.map(fromServer);
    },
  });
}

export function useThreads(documentId: string, enabled: boolean) {
  return useQuery({
    queryKey: annotationKeys.threads(documentId),
    enabled,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/documents/{document_id}/threads", {
          params: { path: { document_id: documentId } },
        }),
      ),
  });
}

export function useMentionable(documentId: string, q: string | null) {
  return useQuery({
    queryKey: annotationKeys.mentionable(documentId, q ?? ""),
    enabled: q !== null,
    staleTime: 60_000,
    queryFn: (): Promise<Mentionable[]> =>
      unwrap(
        api.GET("/api/v1/documents/{document_id}/mentionable", {
          params: { path: { document_id: documentId }, query: q ? { q } : {} },
        }),
      ),
  });
}

export interface Draft {
  id: string;
  page_index: number;
  type: AnnotationType;
  geometry: Geometry;
  style: AnnotationStyle;
  content: string | null;
}

/** Bound to one document and the app's QueryClient; shared by the canvas and undo/redo. */
export class AnnotationOps {
  private chains = new Map<string, Promise<unknown>>();

  constructor(
    private readonly qc: QueryClient,
    readonly documentId: string,
    private readonly author: { id: string; name: string },
  ) {}

  private get key() {
    return annotationKeys.list(this.documentId);
  }

  list(): Annotation[] {
    return this.qc.getQueryData<Annotation[]>(this.key) ?? [];
  }

  get(id: string): Annotation | undefined {
    return this.list().find((a) => a.id === id);
  }

  private set(update: (items: Annotation[]) => Annotation[]): void {
    this.qc.setQueryData<Annotation[]>(this.key, (items) => update(items ?? []));
  }

  private upsert(a: Annotation): void {
    this.set((items) =>
      items.some((x) => x.id === a.id) ? items.map((x) => (x.id === a.id ? a : x)) : [...items, a],
    );
  }

  /** Run `fn` after earlier writes to the same annotation; on failure, resync from the server. */
  private serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(fn);
    this.chains.set(id, next);
    return next.catch(async (err: unknown) => {
      await this.qc.invalidateQueries({ queryKey: this.key });
      throw err;
    });
  }

  private rev(id: string): string {
    return `"${String(this.get(id)?.rev ?? 0)}"`;
  }

  create(draft: Draft): Promise<Annotation> {
    const now = new Date().toISOString();
    this.upsert({
      ...draft,
      document_id: this.documentId,
      version_id: "",
      rev: 0,
      author: this.author,
      created_at: now,
      updated_at: now,
      deleted_at: null,
      pending: true,
    });
    return this.serial(draft.id, async () => {
      const saved = fromServer(
        await unwrap(
          api.POST("/api/v1/documents/{document_id}/annotations", {
            params: { path: { document_id: this.documentId } },
            body: {
              id: draft.id,
              page_index: draft.page_index,
              type: draft.type,
              geometry: draft.geometry as unknown as Record<string, never>,
              style: draft.style,
              content: draft.content,
            },
          }),
        ),
      );
      this.upsert(saved);
      return saved;
    });
  }

  update(id: string, to: Partial<Snapshot>): Promise<Annotation> {
    const current = this.get(id);
    if (current) this.upsert({ ...current, ...to });
    return this.serial(id, async () => {
      try {
        const saved = fromServer(
          await unwrap(
            api.PATCH("/api/v1/annotations/{annotation_id}", {
              params: { path: { annotation_id: id }, header: { "if-match": this.rev(id) } },
              body: {
                ...(to.geometry
                  ? { geometry: to.geometry as unknown as Record<string, never> }
                  : {}),
                ...(to.style ? { style: to.style } : {}),
                ...("content" in to ? { content: to.content ?? null } : {}),
              },
            }),
          ),
        );
        this.upsert(saved);
        return saved;
      } catch (err) {
        if (err instanceof ApiError && err.status === 412) {
          throw new ApiError(412, err.problem, "Someone else changed this annotation. Reloaded.");
        }
        throw err;
      }
    });
  }

  remove(id: string): Promise<void> {
    this.set((items) => items.filter((a) => a.id !== id));
    return this.serial(id, async () => {
      await unwrap(
        api.DELETE("/api/v1/annotations/{annotation_id}", {
          params: { path: { annotation_id: id } },
        }),
      );
    });
  }

  restore(id: string): Promise<Annotation> {
    return this.serial(id, async () => {
      const saved = fromServer(
        await unwrap(
          api.POST("/api/v1/annotations/{annotation_id}/restore", {
            params: { path: { annotation_id: id } },
          }),
        ),
      );
      this.upsert(saved);
      return saved;
    });
  }

  /** Wait for every pending write (tests, and before exporting). */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.chains.values()]);
  }
}

// ------------------------------------------------------------------ threads

export async function createThread(
  qc: QueryClient,
  documentId: string,
  body: { annotation_id?: string; page_index?: number; body: string },
): Promise<ThreadOut> {
  const thread = await unwrap(
    api.POST("/api/v1/documents/{document_id}/threads", {
      params: { path: { document_id: documentId } },
      body,
    }),
  );
  await qc.invalidateQueries({ queryKey: annotationKeys.threads(documentId) });
  return thread;
}

export async function reply(qc: QueryClient, documentId: string, threadId: string, body: string) {
  await unwrap(
    api.POST("/api/v1/threads/{thread_id}/comments", {
      params: { path: { thread_id: threadId } },
      body: { body },
    }),
  );
  await qc.invalidateQueries({ queryKey: annotationKeys.threads(documentId) });
}

export async function setResolved(
  qc: QueryClient,
  documentId: string,
  threadId: string,
  resolved: boolean,
) {
  const path = resolved
    ? "/api/v1/threads/{thread_id}/resolve"
    : "/api/v1/threads/{thread_id}/reopen";
  await unwrap(api.POST(path, { params: { path: { thread_id: threadId } } }));
  await qc.invalidateQueries({ queryKey: annotationKeys.threads(documentId) });
}

export async function deleteComment(qc: QueryClient, documentId: string, commentId: string) {
  await unwrap(
    api.DELETE("/api/v1/comments/{comment_id}", { params: { path: { comment_id: commentId } } }),
  );
  await qc.invalidateQueries({ queryKey: annotationKeys.threads(documentId) });
}

// ------------------------------------------------------------------ XFDF

/** Authenticated fetch through the typed client, as a Blob (the API returns XML). */
export async function exportXfdf(documentId: string): Promise<Blob> {
  const { data, response } = await api.GET(
    "/api/v1/documents/{document_id}/annotations/export.xfdf",
    { params: { path: { document_id: documentId } }, parseAs: "blob" },
  );
  if (!response.ok || !data) throw new ApiError(response.status, null, response.statusText);
  return data;
}

export async function importXfdf(qc: QueryClient, documentId: string, file: File) {
  const result = await unwrap(
    api.POST("/api/v1/documents/{document_id}/annotations/import", {
      params: { path: { document_id: documentId } },
      body: file as unknown as string,
      bodySerializer: (b: unknown) => b as Blob,
      headers: { "Content-Type": "application/vnd.adobe.xfdf" },
    }),
  );
  await qc.invalidateQueries({ queryKey: annotationKeys.list(documentId) });
  return result;
}
