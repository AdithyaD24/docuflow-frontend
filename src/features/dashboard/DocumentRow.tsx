import {
  Download,
  ExternalLink,
  FileText,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { formatBytes, timeAgo } from "@/lib/format";
import { errorMessage } from "@/lib/problem";

import {
  downloadDocument,
  useRenameDocument,
  useRestoreDocument,
  useTrashDocument,
} from "../documents/queries";
import type { DocumentOut } from "../documents/types";
import { StatusBadge } from "./StatusBadge";

export function DocumentRow({ doc, trashed }: { doc: DocumentOut; trashed: boolean }) {
  const navigate = useNavigate();
  const rename = useRenameDocument();
  const trash = useTrashDocument();
  const restore = useRestoreDocument();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(doc.name);
  const ready = doc.status === "ready" && !trashed;

  return (
    <tr className="group border-border hover:bg-muted/50 border-b last:border-0">
      <td className="max-w-0 py-2 pr-3 pl-4">
        <div className="flex items-center gap-3">
          <FileText className="size-5 shrink-0 text-red-500" aria-hidden />
          {ready ? (
            <Link
              to={`/d/${doc.id}`}
              className="truncate font-medium hover:underline"
              title={doc.name}
            >
              {doc.name}
            </Link>
          ) : (
            <span className="text-muted-foreground truncate font-medium" title={doc.name}>
              {doc.name}
            </span>
          )}
        </div>
      </td>
      <td className="px-3 py-2">
        <StatusBadge status={doc.status} />
      </td>
      <td className="text-muted-foreground hidden px-3 py-2 text-sm tabular-nums md:table-cell">
        {doc.page_count ?? "—"}
      </td>
      <td className="text-muted-foreground hidden px-3 py-2 text-sm tabular-nums md:table-cell">
        {formatBytes(doc.size_bytes)}
      </td>
      <td className="text-muted-foreground hidden px-3 py-2 text-sm lg:table-cell">
        <time dateTime={doc.updated_at} title={new Date(doc.updated_at).toLocaleString()}>
          {timeAgo(doc.updated_at)}
        </time>
      </td>
      <td className="py-2 pr-4 pl-3 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${doc.name}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {trashed ? (
              <DropdownMenuItem
                onSelect={() =>
                  restore.mutate(doc.id, {
                    onSuccess: () => toast.success(`Restored “${doc.name}”`),
                    onError: (e) => toast.error(errorMessage(e)),
                  })
                }
              >
                <RotateCcw /> Restore
              </DropdownMenuItem>
            ) : (
              <>
                <DropdownMenuItem disabled={!ready} onSelect={() => navigate(`/d/${doc.id}`)}>
                  <ExternalLink /> Open
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setRenaming(true)}>
                  <Pencil /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!ready}
                  onSelect={() =>
                    void downloadDocument(doc.id).catch((e: unknown) =>
                      toast.error(errorMessage(e)),
                    )
                  }
                >
                  <Download /> Download
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive"
                  onSelect={() =>
                    trash.mutate(doc.id, {
                      onSuccess: () =>
                        toast(`Moved “${doc.name}” to trash`, {
                          action: { label: "Undo", onClick: () => restore.mutate(doc.id) },
                        }),
                      onError: (e) => toast.error(errorMessage(e)),
                    })
                  }
                >
                  <Trash2 /> Move to trash
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <Dialog open={renaming} onOpenChange={setRenaming} title="Rename document">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const next = name.trim();
              if (!next || next === doc.name) return setRenaming(false);
              rename.mutate(
                { id: doc.id, name: next },
                {
                  onSuccess: () => setRenaming(false),
                  onError: (err) => toast.error(errorMessage(err)),
                },
              );
            }}
          >
            <Input
              aria-label="Name"
              value={name}
              maxLength={255}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={rename.isPending}>
                Save
              </Button>
            </div>
          </form>
        </Dialog>
      </td>
    </tr>
  );
}
