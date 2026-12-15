import {
  ArrowLeft,
  ChevronDown,
  Download,
  FileDown,
  History,
  Link2,
  Menu,
  Minimize2,
  MoreHorizontal,
  Printer,
  Share2,
  Stamp,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { timeAgo } from "@/lib/format";
import { errorMessage } from "@/lib/problem";

import { useRenameDocument } from "../documents/queries";
import { usePageOpsUi } from "../pageops/store";
import { ActivityPanelToggle } from "../sharing/ActivityPanel";
import { ShareDialog } from "../sharing/ShareDialog";
import { useDocumentActions } from "../pageops/useDocumentActions";
import { NotificationBell } from "../notifications/NotificationBell";
import { ConnectionBadge } from "../realtime/ConnectionBadge";
import { PresenceAvatars } from "../realtime/PresenceAvatars";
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
  const navigate = useNavigate();
  const openVersions = usePageOpsUi((s) => s.setVersionsOpen);
  const actions = useDocumentActions(doc);
  const canEdit = doc.my_permission === "editor" || doc.my_permission === "owner";
  const canShare = doc.my_permission === "owner";
  const [sharing, setSharing] = useState(false);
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
      <button
        type="button"
        title="Version history"
        className="text-muted-foreground hover:text-foreground hidden text-xs underline-offset-2 hover:underline sm:inline"
        onClick={() => openVersions(true)}
      >
        Edited {timeAgo(doc.updated_at)}
      </button>

      <div className="ml-auto flex items-center gap-2">
        <ConnectionBadge />
        <PresenceAvatars documentId={doc.id} />
        <NotificationBell />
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
            <DropdownMenuItem onSelect={() => void actions.exportPdf(false)}>
              <FileDown /> Download with annotations
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void actions.exportPdf(true)}>
              <Stamp /> Download flattened
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void printDocument(doc.id)}>
              <Printer /> Print
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => openVersions(true)}>
              <History /> Version history
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!canEdit} onSelect={() => void actions.compress()}>
              <Minimize2 /> Compress
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex">
          <Tooltip
            content={canShare ? "Invite people or create a link" : "Only the owner can share"}
          >
            <span>
              <Button
                size="sm"
                className="rounded-r-none"
                disabled={!canShare}
                onClick={() => setSharing(true)}
              >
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
              <DropdownMenuItem disabled={!canShare} onSelect={() => setSharing(true)}>
                <Share2 /> Share
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={copyLink}>
                <Link2 /> Copy link
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!canShare} onSelect={() => setSharing(true)}>
                <Users /> Manage access
              </DropdownMenuItem>
              <ActivityPanelToggle disabled={!canEdit} />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {sharing ? (
          <ShareDialog open documentId={doc.id} documentName={doc.name} onOpenChange={setSharing} />
        ) : null}
      </div>
    </header>
  );
}
