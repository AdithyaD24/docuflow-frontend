import {
  ArrowLeft,
  ChevronDown,
  Download,
  Link2,
  Menu,
  MoreHorizontal,
  Printer,
  Share2,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { initials } from "@/app/UserMenu";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { useAuth } from "@/features/auth/store";
import { timeAgo } from "@/lib/format";
import { errorMessage } from "@/lib/problem";

import { useRenameDocument } from "../documents/queries";
import type { DocumentDetail } from "../documents/types";
import { copyLink, download, printDocument } from "./actions";

function EditableName({ doc }: { doc: DocumentDetail }) {
  const rename = useRenameDocument();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(doc.name);
  const canEdit = doc.my_permission === "editor" || doc.my_permission === "owner";

  const commit = () => {
    setEditing(false);
    const next = value.trim();
    if (!next || next === doc.name) return setValue(doc.name);
    rename.mutate(
      { id: doc.id, name: next },
      {
        onError: (e) => {
          setValue(doc.name);
          toast.error(errorMessage(e));
        },
      },
    );
  };

  if (!canEdit) return <h1 className="truncate text-sm font-semibold">{doc.name}</h1>;
  return editing ? (
    <input
      aria-label="Document name"
      className="border-ring bg-background h-8 w-[min(40vw,24rem)] rounded-md border px-2 text-sm font-semibold outline-none"
      value={value}
      maxLength={255}
      autoFocus
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          setValue(doc.name);
          setEditing(false);
        }
      }}
    />
  ) : (
    <h1>
      <button
        type="button"
        title="Rename"
        className="hover:bg-muted max-w-[40vw] truncate rounded-md px-2 py-1 text-sm font-semibold"
        onClick={() => setEditing(true)}
      >
        {doc.name}
      </button>
    </h1>
  );
}

export function TopBar({ doc }: { doc: DocumentDetail }) {
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  return (
    <header className="border-border bg-background flex h-12 shrink-0 items-center gap-2 border-b px-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Main menu">
            <Menu />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => navigate("/")}>
            <ArrowLeft /> Back to files
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Link to="/" className="sr-only">
        Back to files
      </Link>
      <EditableName doc={doc} />
      <Tooltip content="Version history arrives with page operations">
        <span className="text-muted-foreground hidden text-xs sm:inline">
          Edited {timeAgo(doc.updated_at)}
        </span>
      </Tooltip>

      <div className="ml-auto flex items-center gap-2">
        <div className="flex -space-x-2" aria-label="People viewing this document">
          {user ? (
            <Tooltip content={`${user.name} (you)`}>
              <span className="bg-primary text-primary-foreground ring-background flex size-7 items-center justify-center rounded-full text-[11px] font-semibold ring-2">
                {initials(user.name)}
              </span>
            </Tooltip>
          ) : null}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="More actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => download(doc.id)}>
              <Download /> Download
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void printDocument(doc.id)}>
              <Printer /> Print
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex">
          <Tooltip content="Sharing arrives in a later release">
            <span>
              <Button size="sm" className="rounded-r-none" disabled>
                <Share2 /> Share
              </Button>
            </span>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                className="border-primary-foreground/20 rounded-l-none border-l px-2"
                aria-label="Share options"
              >
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled>
                <Share2 /> Share
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={copyLink}>
                <Link2 /> Copy link
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled>
                <Users /> Manage access
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
