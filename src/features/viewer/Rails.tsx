import {
  Bot,
  Download,
  FilePen,
  Highlighter,
  LayoutGrid,
  Link2,
  MessageSquare,
  PenLine,
  Printer,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Type,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { useAiPanel } from "../ai/store";
import { useAnnotationEditor } from "../annotations/store";
import { copyLink, download, printDocument } from "./actions";
import { IconButton } from "./IconButton";
import { useViewer, type ToolGroup } from "./store";

const GROUPS: { id: ToolGroup; label: string; icon: ReactNode; ready: boolean; phase?: string }[] =
  [
    { id: "popular", label: "Popular", icon: <Star />, ready: true },
    { id: "fill-sign", label: "Fill & Sign", icon: <PenLine />, ready: true },
    { id: "annotate", label: "Annotate", icon: <Highlighter />, ready: true },
    { id: "edit-text", label: "Edit Text", icon: <Type />, ready: false, phase: "Text editing" },
    { id: "security", label: "Security", icon: <ShieldCheck />, ready: true },
    { id: "organize", label: "Organize", icon: <LayoutGrid />, ready: true },
    { id: "explore", label: "Explore", icon: <Sparkles />, ready: true },
  ];

/** Left rail: tool groups (spec §12). Groups light up as their phases ship. */
export function LeftRail() {
  const group = useViewer((s) => s.group);
  const setGroup = useViewer((s) => s.setGroup);
  return (
    <nav
      aria-label="Tool groups"
      className="border-border bg-background flex w-16 shrink-0 flex-col items-center gap-1 border-r py-2"
    >
      {GROUPS.map((g) => (
        <IconButton
          key={g.id}
          side="right"
          label={g.ready ? g.label : `${g.label} (coming soon: ${g.phase ?? ""})`}
          active={group === g.id}
          disabled={!g.ready}
          onClick={() => setGroup(g.id)}
          className={cn(
            "h-auto w-14 flex-col gap-0.5 py-1.5 text-[10px] leading-tight font-normal",
            "[&_svg]:size-5",
          )}
        >
          {g.icon}
          <span aria-hidden>{g.label}</span>
        </IconButton>
      ))}
    </nav>
  );
}

/** Right rail: search, comments, download, print, copy link, AI (spec §12). */
export function RightRail({ documentId }: { documentId: string }) {
  const searchOpen = useViewer((s) => s.searchOpen);
  const setSearchOpen = useViewer((s) => s.setSearchOpen);
  const commentsOpen = useAnnotationEditor((s) => s.commentsOpen);
  const openComments = useAnnotationEditor((s) => s.openComments);
  const aiOpen = useAiPanel((s) => s.open);
  const showAi = useAiPanel((s) => s.show);
  const closeAi = useAiPanel((s) => s.close);
  return (
    <aside
      aria-label="Document actions"
      className="border-border bg-background flex w-12 shrink-0 flex-col items-center gap-1 border-l py-2"
    >
      <IconButton
        side="left"
        label="Search in document"
        shortcut="Control+F"
        active={searchOpen}
        onClick={() => setSearchOpen(!searchOpen)}
      >
        <Search />
      </IconButton>
      <IconButton
        side="left"
        label="Comments"
        active={commentsOpen}
        onClick={() => openComments(!commentsOpen)}
      >
        <MessageSquare />
      </IconButton>
      <IconButton side="left" label="Download" onClick={() => download(documentId)}>
        <Download />
      </IconButton>
      <IconButton
        side="left"
        label="Print"
        shortcut="Control+P"
        onClick={() => void printDocument(documentId)}
      >
        <Printer />
      </IconButton>
      <IconButton side="left" label="Copy link" onClick={copyLink}>
        <Link2 />
      </IconButton>
      <div className="mt-auto" />
      <IconButton
        side="left"
        label="AI assistant"
        active={aiOpen}
        onClick={() => (aiOpen ? closeAi() : showAi(useAiPanel.getState().tab))}
      >
        <Bot />
      </IconButton>
      <IconButton side="left" label="Request signatures (coming soon)" disabled>
        <FilePen />
      </IconButton>
    </aside>
  );
}
