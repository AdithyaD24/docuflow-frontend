import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import { api, unwrap } from "@/lib/api";

import { PROCESSING_STATUSES, type DocumentDetail, type SortKey } from "./types";

export const keys = {
  workspaces: ["workspaces"] as const,
  folders: (workspaceId: string, parentId: string | null) =>
    ["folders", workspaceId, parentId] as const,
  documents: (filter: DocumentFilter) => ["documents", filter] as const,
  allDocuments: ["documents"] as const,
  document: (id: string) => ["document", id] as const,
  job: (id: string) => ["job", id] as const,
};

export interface DocumentFilter {
  workspaceId: string;
  folderId: string | null;
  q: string;
  trashed: boolean;
  sort: SortKey;
}

export function useWorkspaces() {
  return useQuery({
    queryKey: keys.workspaces,
    queryFn: () => unwrap(api.GET("/api/v1/workspaces", { params: { query: { limit: 100 } } })),
    select: (page) => page.items,
    staleTime: 60_000,
  });
}

export function useFolders(workspaceId: string | null, parentId: string | null) {
  return useQuery({
    queryKey: keys.folders(workspaceId ?? "", parentId),
    enabled: workspaceId !== null,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/folders", {
          params: {
            query: {
              workspace_id: workspaceId ?? "",
              ...(parentId ? { parent_id: parentId } : {}),
            },
          },
        }),
      ),
  });
}

export function useDocuments(filter: DocumentFilter | null) {
  return useInfiniteQuery({
    queryKey: keys.documents(
      filter ?? { workspaceId: "", folderId: null, q: "", trashed: false, sort: "-updated_at" },
    ),
    enabled: filter !== null,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      if (!filter) throw new Error("documents query ran without a filter");
      const f = filter;
      const search = f.q.trim();
      return unwrap(
        api.GET("/api/v1/documents", {
          params: {
            query: {
              workspace_id: f.workspaceId,
              // A search spans the whole workspace; browsing shows one folder level.
              ...(search ? { q: search } : { folder_id: f.folderId ?? "root" }),
              trashed: f.trashed,
              sort: f.sort,
              limit: 50,
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      );
    },
    getNextPageParam: (last) => last.next_cursor ?? null,
    // Keep processing rows fresh until the ingest job settles (WebSocket push arrives in Phase 5).
    refetchInterval: (query) =>
      query.state.data?.pages.some((p) =>
        p.items.some((d) => PROCESSING_STATUSES.includes(d.status)),
      )
        ? 3000
        : false,
  });
}

export function useDocument(id: string) {
  return useQuery({
    queryKey: keys.document(id),
    queryFn: async () => {
      const res = await api.GET("/api/v1/documents/{document_id}", {
        params: { path: { document_id: id } },
      });
      const doc = await unwrap(Promise.resolve(res));
      const detail: DocumentDetail & { etag: string | null } = {
        ...doc,
        etag: res.response.headers.get("ETag"),
      };
      return detail;
    },
    refetchInterval: (query) =>
      query.state.data && PROCESSING_STATUSES.includes(query.state.data.status) ? 2000 : false,
  });
}

function invalidateDocuments(qc: QueryClient, id?: string) {
  void qc.invalidateQueries({ queryKey: keys.allDocuments });
  if (id) void qc.invalidateQueries({ queryKey: keys.document(id) });
}

/** Rename needs the current ETag (If-Match); the list has no ETag, so fetch it first. */
async function currentEtag(id: string): Promise<string> {
  const res = await api.GET("/api/v1/documents/{document_id}", {
    params: { path: { document_id: id } },
  });
  await unwrap(Promise.resolve(res));
  return res.response.headers.get("ETag") ?? "";
}

export function useRenameDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      const etag = await currentEtag(id);
      return unwrap(
        api.PATCH("/api/v1/documents/{document_id}", {
          params: { path: { document_id: id }, header: { "if-match": etag } },
          body: { name },
        }),
      );
    },
    onSettled: (_d, _e, v) => invalidateDocuments(qc, v.id),
  });
}

export function useTrashDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/documents/{document_id}", { params: { path: { document_id: id } } }),
      ),
    onSettled: (_d, _e, id) => invalidateDocuments(qc, id),
  });
}

export function useRestoreDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.POST("/api/v1/documents/{document_id}/restore", {
          params: { path: { document_id: id } },
        }),
      ),
    onSettled: (_d, _e, id) => invalidateDocuments(qc, id),
  });
}

export function useCreateFolder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { workspace_id: string; parent_id: string | null; name: string }) =>
      unwrap(api.POST("/api/v1/folders", { body })),
    onSettled: (_d, _e, v) =>
      qc.invalidateQueries({ queryKey: keys.folders(v.workspace_id, v.parent_id) }),
  });
}

/** Open a short-lived download URL (audited server side) in a new tab. */
export async function downloadDocument(id: string, version?: number): Promise<void> {
  const d = await unwrap(
    api.GET("/api/v1/documents/{document_id}/download", {
      params: { path: { document_id: id }, query: version ? { version } : {} },
    }),
  );
  if (!("url" in d)) throw new Error("Unexpected export job; use Download with annotations");
  const a = document.createElement("a");
  a.href = d.url;
  a.rel = "noopener";
  a.download = d.file_name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
