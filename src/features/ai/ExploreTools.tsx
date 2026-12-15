import { FileText, ListChecks, MessageCircleQuestion } from "lucide-react";

import { Button } from "@/components/ui/button";

import { useAiStatus } from "./api";
import { useAiPanel } from "./store";

/** Context toolbar for the "Explore" group: open the assistant on one of its tools. */
export function ExploreTools() {
  const show = useAiPanel((s) => s.show);
  const status = useAiStatus();
  const off = status.data?.enabled === false;
  return (
    <>
      <Button size="sm" variant="ghost" disabled={off} onClick={() => show("chat")}>
        <MessageCircleQuestion /> Ask the document
      </Button>
      <Button size="sm" variant="ghost" disabled={off} onClick={() => show("summary")}>
        <FileText /> Summarize
      </Button>
      <Button size="sm" variant="ghost" disabled={off} onClick={() => show("extract")}>
        <ListChecks /> Extract fields
      </Button>
      {off ? <span className="text-muted-foreground px-2 text-xs">AI is turned off</span> : null}
    </>
  );
}
