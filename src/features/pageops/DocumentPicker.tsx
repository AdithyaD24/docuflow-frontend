import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";

import { useDocuments } from "../documents/queries";
import type { DocumentDetail } from "../documents/types";

/** Pick other ready documents of the same workspace (insert: one; merge: several, in order). */
export function DocumentPicker({
  open,
  onOpenChange,
  doc,
  mode,
  title,
  description,
  confirm,
  askName = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: DocumentDetail;
  mode: "single" | "multiple";
  title: string;
  description: string;
  confirm: string;
  askName?: boolean;
  onConfirm: (ids: string[], name?: string) => void;
}) {
  const [q, setQ] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [name, setName] = useState(() => `${doc.name.replace(/\.pdf$/i, "")} (merged)`);
  const list = useDocuments(
    open
      ? { workspaceId: doc.workspace_id, folderId: null, q, trashed: false, sort: "-updated_at" }
      : null,
  );
  const docs = (list.data?.pages.flatMap((p) => p.items) ?? []).filter(
    (d) => d.id !== doc.id && d.status === "ready",
  );

  const toggle = (id: string) =>
    setChosen((c) =>
      mode === "single" ? [id] : c.includes(id) ? c.filter((x) => x !== id) : [...c, id],
    );

  const close = (o: boolean) => {
    if (!o) setChosen([]);
    onOpenChange(o);
  };

  return (
    <Dialog open={open} onOpenChange={close} title={title} description={description}>
      <div className="space-y-3">
        <Input
          aria-label="Search documents"
          placeholder="Search all folders"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <ul
          aria-label="Documents"
          className="border-border max-h-64 divide-y overflow-y-auto rounded-md border"
        >
          {list.isPending ? (
            <li className="flex justify-center p-4">
              <Spinner label="Loading documents" />
            </li>
          ) : docs.length === 0 ? (
            <li className="text-muted-foreground p-4 text-sm">No other documents here yet.</li>
          ) : (
            docs.map((d) => {
              const order = chosen.indexOf(d.id);
              return (
                <li key={d.id}>
                  <label className="hover:bg-muted flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                    <input
                      type={mode === "single" ? "radio" : "checkbox"}
                      name="picked-document"
                      checked={order >= 0}
                      onChange={() => toggle(d.id)}
                    />
                    <span className="min-w-0 flex-1 truncate">{d.name}</span>
                    {mode === "multiple" && order >= 0 ? (
                      <span className="text-muted-foreground text-xs tabular-nums">
                        #{order + 2}
                      </span>
                    ) : null}
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {d.page_count ?? "?"} p.
                    </span>
                  </label>
                </li>
              );
            })
          )}
        </ul>
        {askName ? (
          <Input
            aria-label="Name of the new document"
            value={name}
            maxLength={255}
            onChange={(e) => setName(e.target.value)}
          />
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button
            disabled={!chosen.length || (askName && !name.trim())}
            onClick={() => {
              onConfirm(chosen, askName ? name.trim() : undefined);
              close(false);
            }}
          >
            {confirm}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
