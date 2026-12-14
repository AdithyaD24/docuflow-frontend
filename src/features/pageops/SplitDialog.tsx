import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export function SplitDialog({
  open,
  onOpenChange,
  pageCount,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pageCount: number;
  onConfirm: (everyN: number) => void;
}) {
  const [value, setValue] = useState("1");
  const n = Number.parseInt(value, 10);
  const valid = Number.isInteger(n) && n >= 1 && n < Math.max(pageCount, 2);
  const parts = valid ? Math.ceil(pageCount / n) : 0;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Split into documents"
      description="The original stays as it is; each part becomes a new document."
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          onConfirm(n);
          onOpenChange(false);
        }}
      >
        <label className="flex items-center gap-2 text-sm">
          Every
          <Input
            aria-label="Pages per document"
            type="number"
            min={1}
            max={Math.max(pageCount - 1, 1)}
            className="w-20"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          pages
        </label>
        <p className="text-muted-foreground text-sm" aria-live="polite">
          {valid ? `Makes ${String(parts)} documents.` : `Choose 1 to ${String(pageCount - 1)}.`}
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={!valid}>
            Split
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
