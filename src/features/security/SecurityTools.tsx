import { Eraser, KeyRound, ScanText, ShieldCheck, SquareDashed } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import { useAnnotations } from "../annotations/api";
import { useAnnotationEditor } from "../annotations/store";
import type { DocumentDetail } from "../documents/types";
import { useDocumentActions } from "../pageops/useDocumentActions";
import { SuggestRedactions } from "../ai/RedactionSuggestions";
import { IconButton } from "../viewer/IconButton";
import { useViewer } from "../viewer/store";
import { passwordProblem } from "./password";

function Separator() {
  return <div className="bg-border mx-1 h-6 w-px" aria-hidden />;
}

export function ApplyRedactionsDialog({
  open,
  onOpenChange,
  marks,
  isOwner,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  marks: number;
  isOwner: boolean;
  onConfirm: (purgeHistory: boolean) => void;
}) {
  const [purge, setPurge] = useState(isOwner);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Apply redactions?"
      description={`${String(marks)} marked ${marks === 1 ? "area is" : "areas are"} removed for good: text, images and drawings underneath are deleted, not covered.`}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(isOwner && purge);
          onOpenChange(false);
        }}
      >
        {isOwner ? (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={purge}
              onChange={(e) => setPurge(e.target.checked)}
            />
            <span>
              Delete earlier versions too
              <span className="text-muted-foreground block text-xs">
                Otherwise the unredacted content stays in version history.
              </span>
            </span>
          </label>
        ) : (
          <p className="text-muted-foreground text-sm">
            Earlier versions are kept; the owner can remove them from version history.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="destructive">
            Redact permanently
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ProtectDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (password: string) => void;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const problem = passwordProblem(password, confirm);
  const close = (next: boolean) => {
    if (!next) {
      setPassword("");
      setConfirm("");
      setTouched(false);
    }
    onOpenChange(next);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title="Download a password-protected copy"
      description="The copy is encrypted with AES-256; anyone opening it needs this password. DocuFlow doesn't keep it."
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (problem) return;
          onConfirm(password);
          close(false);
        }}
      >
        <Input
          aria-label="Password"
          type="password"
          autoComplete="new-password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Input
          aria-label="Confirm password"
          type="password"
          autoComplete="new-password"
          placeholder="Confirm password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        {touched && problem ? (
          <p role="alert" className="text-destructive text-sm">
            {problem}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button type="submit">Encrypt and download</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Context toolbar for the "Security" group: mark and apply redactions, protected export. */
export function SecurityTools({ doc }: { doc: DocumentDetail }) {
  const tool = useViewer((s) => s.tool);
  const setTool = useViewer((s) => s.setTool);
  const can = useAnnotationEditor((s) => s.can);
  const annotations = useAnnotations(doc.id, doc.status === "ready");
  const marks = (annotations.data ?? []).filter((a) => a.type === "redaction").length;
  const actions = useDocumentActions(doc);
  const [applying, setApplying] = useState(false);
  const [protecting, setProtecting] = useState(false);
  const why = can.redact ? "" : " (editors only)";
  return (
    <>
      <IconButton
        label={`Mark text for redaction${why}`}
        disabled={!can.redact}
        active={tool === "redaction"}
        onClick={() => setTool("redaction")}
      >
        <ScanText />
      </IconButton>
      <IconButton
        label={`Mark area for redaction${why}`}
        disabled={!can.redact}
        active={tool === "redact-area"}
        onClick={() => setTool("redact-area")}
      >
        <SquareDashed />
      </IconButton>
      <SuggestRedactions documentId={doc.id} disabled={!can.redact} />
      <IconButton label="Eraser" active={tool === "eraser"} onClick={() => setTool("eraser")}>
        <Eraser />
      </IconButton>
      <Button
        size="sm"
        variant="destructive"
        className="mx-1"
        disabled={!can.redact || marks === 0}
        onClick={() => setApplying(true)}
      >
        <ShieldCheck /> Apply redactions{marks ? ` (${String(marks)})` : ""}
      </Button>
      <Separator />
      <Button size="sm" variant="ghost" onClick={() => setProtecting(true)}>
        <KeyRound /> Protect with password
      </Button>
      <Separator />
      {applying ? (
        <ApplyRedactionsDialog
          open
          onOpenChange={setApplying}
          marks={marks}
          isOwner={doc.my_permission === "owner"}
          onConfirm={(purge) => {
            setTool("select");
            void actions.redact(purge);
          }}
        />
      ) : null}
      <ProtectDialog
        open={protecting}
        onOpenChange={setProtecting}
        onConfirm={(password) => void actions.exportProtected(password)}
      />
    </>
  );
}
