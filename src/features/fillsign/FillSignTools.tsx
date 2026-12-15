import { FileSearch, PenLine, X } from "lucide-react";

import { Button } from "@/components/ui/button";

import { useAnnotationEditor } from "../annotations/store";
import type { DocumentDetail } from "../documents/types";
import { useDocumentActions } from "../pageops/useDocumentActions";
import { useViewer } from "../viewer/store";
import { useForm } from "./api";
import { SignaturePreview } from "./SignatureDialog";
import { useFillSign } from "./store";

function Separator() {
  return <div className="bg-border mx-1 h-6 w-px" aria-hidden />;
}

/** Context toolbar for "Fill & Sign": signatures, form status, OCR for scans. */
export function FillSignTools({ doc }: { doc: DocumentDetail }) {
  const canSign = useAnnotationEditor((s) => s.can.sign);
  const tool = useViewer((s) => s.tool);
  const pending = useFillSign((s) => s.pending);
  const openDialog = useFillSign((s) => s.openDialog);
  const form = useForm(doc.id, doc.status === "ready");
  const actions = useDocumentActions(doc);
  const canEdit = doc.my_permission === "editor" || doc.my_permission === "owner";
  const fieldCount = new Set(form.data?.fields.map((f) => f.name)).size;
  const placing = tool === "signature" && pending;

  return (
    <>
      <Button
        size="sm"
        variant={placing ? "secondary" : "ghost"}
        disabled={!canSign}
        title={canSign ? undefined : "Editors and owners can sign"}
        onClick={() => openDialog(true)}
      >
        <PenLine /> Add signature
      </Button>
      {placing ? (
        <span
          className="bg-primary/10 text-foreground flex items-center gap-2 rounded-md px-2 py-1 text-xs"
          role="status"
        >
          <SignaturePreview sig={pending} className="h-5" />
          Click on a page to place it
          <button
            type="button"
            aria-label="Stop placing the signature"
            onClick={() => useViewer.getState().setTool("select")}
          >
            <X className="size-3.5" />
          </button>
        </span>
      ) : null}
      <Separator />
      <span className="text-muted-foreground px-1 text-xs whitespace-nowrap" aria-live="polite">
        {form.isPending
          ? "Checking for form fields…"
          : fieldCount
            ? `${String(fieldCount)} form field${fieldCount === 1 ? "" : "s"}${canSign ? "" : " (view only)"}`
            : "No form fields"}
      </span>
      {doc.is_scanned ? (
        <>
          <Separator />
          <Button
            size="sm"
            variant="ghost"
            disabled={!canEdit}
            title="Recognize the text in this scan so it can be searched and selected"
            onClick={() => void actions.makeSearchable()}
          >
            <FileSearch /> Make searchable
          </Button>
        </>
      ) : null}
      <Separator />
    </>
  );
}
