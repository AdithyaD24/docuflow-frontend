import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  FileText,
  Folder,
  FolderPlus,
  Home,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { usePreferences } from "@/app/preferences";
import { UserMenu } from "@/app/UserMenu";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { TextMatches } from "@/features/search/TextMatches";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/problem";
import { cn } from "@/lib/utils";

import {
  keys,
  useCreateFolder,
  useDocuments,
  useFolders,
  useWorkspaces,
  type DocumentFilter,
} from "../documents/queries";
import type { SortKey, WorkspaceOut } from "../documents/types";
import { onUploadSettled, useUploads } from "../documents/uploadStore";
import { DocumentRow } from "./DocumentRow";
import { UploadPanel } from "./UploadPanel";

interface Crumb {
  id: string;
  name: string;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function canUpload(ws: WorkspaceOut | undefined): boolean {
  return ws !== undefined && ws.my_role !== "viewer";
}

export function DashboardPage({ trashed = false }: { trashed?: boolean }) {
  const workspaces = useWorkspaces();
  const storedWorkspace = usePreferences((s) => s.workspaceId);
  const setWorkspaceId = usePreferences((s) => s.setWorkspaceId);
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const workspace = workspaces.data?.find((w) => w.id === storedWorkspace) ?? workspaces.data?.[0];
  const folderId = trashed ? null : params.get("folder");
  const trail = useMemo(
    () => (location.state as { trail?: Crumb[] } | null)?.trail ?? [],
    [location.state],
  );
  const [query, setQuery] = useState(params.get("q") ?? "");
  const q = useDebounced(query, 300);
  const [sort, setSort] = useState<SortKey>("-updated_at");

  const filter: DocumentFilter | null = workspace
    ? { workspaceId: workspace.id, folderId, q, trashed, sort }
    : null;
  const docs = useDocuments(filter);
  const folders = useFolders(trashed || q ? null : (workspace?.id ?? null), folderId);
  const createFolder = useCreateFolder();
  const addUploads = useUploads((s) => s.add);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(
    () => onUploadSettled(() => void qc.invalidateQueries({ queryKey: keys.allDocuments })),
    [qc],
  );

  useEffect(() => {
    const next = new URLSearchParams(params);
    if (q) next.set("q", q);
    else next.delete("q");
    if (next.toString() !== params.toString())
      setParams(next, { replace: true, state: location.state as unknown });
  }, [q, params, setParams, location.state]);

  // Infinite scroll: load the next page when the sentinel comes into view.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = docs;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const openFolder = (id: string | null, name?: string) => {
    const index = trail.findIndex((c) => c.id === id);
    const nextTrail =
      id === null
        ? []
        : index >= 0
          ? trail.slice(0, index + 1)
          : [...trail, { id, name: name ?? "Folder" }];
    setQuery("");
    void navigate(id ? `/?folder=${id}` : "/", { state: { trail: nextTrail } });
  };

  const startUpload = (files: FileList | File[] | null) => {
    if (!files?.length || !workspace) return;
    if (!canUpload(workspace)) {
      toast.error("You have view-only access to this workspace");
      return;
    }
    addUploads([...files], workspace.id, folderId);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!trashed) startUpload(e.dataTransfer.files);
  };

  const items = docs.data?.pages.flatMap((p) => p.items) ?? [];
  const folderList = folders.data ?? [];

  return (
    <div className="flex h-full flex-col">
      <header className="border-border flex h-14 shrink-0 items-center gap-4 border-b px-4">
        <Link to="/" className="flex items-center gap-2 font-semibold">
          <FileText className="text-primary size-5" aria-hidden /> DocuFlow
        </Link>
        {workspaces.data && workspaces.data.length > 1 ? (
          <select
            aria-label="Workspace"
            className="border-border bg-background h-8 rounded-md border px-2 text-sm"
            value={workspace?.id}
            onChange={(e) => {
              setWorkspaceId(e.target.value);
              openFolder(null);
            }}
          >
            {workspaces.data.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-muted-foreground text-sm">{workspace?.name}</span>
        )}
        <div className="relative ml-auto w-full max-w-md">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 size-4"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search documents"
            placeholder="Search names and text"
            className="pl-8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <NotificationBell />
        <UserMenu />
      </header>

      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Library"
          className="border-border hidden w-56 shrink-0 space-y-1 border-r p-3 sm:block"
        >
          <Button
            className="mb-3 w-full"
            disabled={trashed || !canUpload(workspace)}
            onClick={() => fileInput.current?.click()}
          >
            <Upload /> Upload PDF
          </Button>
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              cn(
                "hover:bg-muted flex items-center gap-2 rounded-md px-3 py-2 text-sm",
                isActive && "bg-muted font-medium",
              )
            }
          >
            <Home className="size-4" aria-hidden /> My files
          </NavLink>
          <NavLink
            to="/trash"
            className={({ isActive }) =>
              cn(
                "hover:bg-muted flex items-center gap-2 rounded-md px-3 py-2 text-sm",
                isActive && "bg-muted font-medium",
              )
            }
          >
            <Trash2 className="size-4" aria-hidden /> Trash
          </NavLink>
        </nav>

        <main
          className={cn(
            "relative min-w-0 flex-1 overflow-y-auto",
            dragging && "ring-primary/40 ring-4 ring-inset",
          )}
          onDragOver={(e) => {
            if (trashed) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setDragging(false);
          }}
          onDrop={onDrop}
        >
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            onChange={(e) => {
              startUpload(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="flex flex-wrap items-center gap-2 px-6 pt-5 pb-3">
            <h1 className="sr-only">{trashed ? "Trash" : "My files"}</h1>
            {trashed ? (
              <span className="text-lg font-semibold">Trash</span>
            ) : q ? (
              <span className="text-lg font-semibold">Results for “{q}”</span>
            ) : (
              <ol
                className="flex flex-wrap items-center gap-1 text-lg font-semibold"
                aria-label="Folder path"
              >
                <li>
                  <button
                    type="button"
                    className="hover:underline"
                    onClick={() => openFolder(null)}
                  >
                    My files
                  </button>
                </li>
                {folderId && !trail.length ? (
                  <li className="flex items-center gap-1">
                    <ChevronRight className="text-muted-foreground size-4" aria-hidden /> …
                  </li>
                ) : null}
                {trail.map((c) => (
                  <li key={c.id} className="flex items-center gap-1">
                    <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                    <button
                      type="button"
                      className="hover:underline"
                      onClick={() => openFolder(c.id)}
                    >
                      {c.name}
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <div className="ml-auto flex items-center gap-2">
              {!trashed && !q ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!canUpload(workspace)}
                  onClick={() => setNewFolder("")}
                >
                  <FolderPlus /> New folder
                </Button>
              ) : null}
              <select
                aria-label="Sort by"
                className="border-border bg-background h-8 rounded-md border px-2 text-sm"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
              >
                <option value="-updated_at">Last modified</option>
                <option value="-created_at">Newest</option>
                <option value="name">Name A–Z</option>
                <option value="-name">Name Z–A</option>
              </select>
            </div>
          </div>

          {folderList.length ? (
            <ul
              className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2 px-6 pb-4"
              aria-label="Folders"
            >
              {folderList.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => openFolder(f.id, f.name)}
                    className="border-border hover:bg-muted flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm"
                  >
                    <Folder className="size-4 shrink-0 text-amber-500" aria-hidden />
                    <span className="truncate">{f.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {!trashed && q ? <TextMatches q={q} workspaceId={workspace?.id ?? null} /> : null}

          {workspaces.isError ? (
            <ErrorState
              message={errorMessage(workspaces.error)}
              onRetry={() => void workspaces.refetch()}
            />
          ) : docs.isError ? (
            <ErrorState message={errorMessage(docs.error)} onRetry={() => void docs.refetch()} />
          ) : docs.isPending || workspaces.isPending ? (
            <div className="flex justify-center py-16">
              <Spinner label="Loading documents" />
            </div>
          ) : !items.length && !folderList.length ? (
            trashed ? (
              <EmptyState icon={<Trash2 />} title="Trash is empty">
                Deleted documents stay here for 30 days.
              </EmptyState>
            ) : q ? (
              <EmptyState icon={<Search />} title="No matches">
                No document names match “{q}”.
              </EmptyState>
            ) : (
              <EmptyState
                icon={<Upload />}
                title="Drop PDFs here"
                action={
                  <Button
                    disabled={!canUpload(workspace)}
                    onClick={() => fileInput.current?.click()}
                  >
                    <Upload /> Upload PDF
                  </Button>
                }
              >
                Or use the upload button. Files are virus-scanned before they open.
              </EmptyState>
            )
          ) : items.length ? (
            <div className="px-6 pb-8">
              <table className="w-full table-fixed text-left">
                <thead className="border-border text-muted-foreground border-b text-xs uppercase">
                  <tr>
                    <th scope="col" className="py-2 pr-3 pl-4 font-medium">
                      Name
                    </th>
                    <th scope="col" className="w-32 px-3 py-2 font-medium">
                      Status
                    </th>
                    <th scope="col" className="hidden w-20 px-3 py-2 font-medium md:table-cell">
                      Pages
                    </th>
                    <th scope="col" className="hidden w-24 px-3 py-2 font-medium md:table-cell">
                      Size
                    </th>
                    <th scope="col" className="hidden w-36 px-3 py-2 font-medium lg:table-cell">
                      Modified
                    </th>
                    <th scope="col" className="w-14 py-2 pr-4 pl-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((d) => (
                    <DocumentRow key={d.id} doc={d} trashed={trashed} />
                  ))}
                </tbody>
              </table>
              <div ref={sentinel} className="flex justify-center py-4">
                {docs.isFetchingNextPage ? <Spinner label="Loading more" /> : null}
              </div>
            </div>
          ) : null}
        </main>
      </div>

      <Dialog
        open={newFolder !== null}
        onOpenChange={(o) => !o && setNewFolder(null)}
        title="New folder"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const name = (newFolder ?? "").trim();
            if (!name || !workspace) return;
            createFolder.mutate(
              { workspace_id: workspace.id, parent_id: folderId, name },
              {
                onSuccess: () => setNewFolder(null),
                onError: (err) => toast.error(errorMessage(err)),
              },
            );
          }}
        >
          <Input
            aria-label="Folder name"
            value={newFolder ?? ""}
            maxLength={255}
            autoFocus
            onChange={(e) => setNewFolder(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNewFolder(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createFolder.isPending}>
              Create
            </Button>
          </div>
        </form>
      </Dialog>
      <UploadPanel />
    </div>
  );
}
