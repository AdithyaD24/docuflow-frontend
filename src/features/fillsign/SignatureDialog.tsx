import { Eraser, Trash2 } from "lucide-react";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import type { Point } from "@/lib/pdfCoords";
import { errorMessage } from "@/lib/problem";
import { cn } from "@/lib/utils";

import { svgPath } from "../annotations/geometry";
import { useSignatureMutations, useSignatures } from "./api";
import { fromSaved, placeSignature } from "./place";
import { normalizeStrokes } from "./signature";
import { useFillSign, type PendingSignature } from "./store";

const SCRIPT = "'Segoe Script', 'Brush Script MT', 'Snell Roundhand', cursive";

/** A saved signature drawn small (unit strokes in a viewBox), for pickers. */
export function SignaturePreview({
  sig,
  className,
}: {
  sig: PendingSignature;
  className?: string;
}) {
  const h = 100;
  const w = h * sig.aspectRatio;
  return (
    <svg
      viewBox={`0 0 ${String(w)} ${String(h)}`}
      className={cn("h-10 w-auto", className)}
      aria-hidden
    >
      {sig.strokes ? (
        sig.strokes.map((s, i) => (
          <path
            key={i}
            d={svgPath(s.map(([u, v]): Point => [u * w, v * h]))}
            fill="none"
            stroke="#1c3a8a"
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))
      ) : (
        <text
          x={w / 2}
          y={h / 2}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily={SCRIPT}
          fontStyle="italic"
          fontSize={60}
          fill="#1c3a8a"
        >
          {sig.text}
        </text>
      )}
    </svg>
  );
}

function DrawPad({ onChange }: { onChange: (strokes: Point[][]) => void }) {
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const drawing = useRef(false);
  const at = (e: ReactPointerEvent<SVGSVGElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect();
    return [Math.round(e.clientX - box.left), Math.round(e.clientY - box.top)];
  };
  const update = (next: Point[][]) => {
    setStrokes(next);
    onChange(next);
  };
  return (
    <div className="space-y-2">
      <svg
        role="img"
        aria-label="Signature pad: draw with your mouse, pen or finger"
        className="border-border h-40 w-full touch-none rounded-md border bg-white"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          update([...strokes, [at(e)]]);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const last = strokes.at(-1);
          if (!last) return;
          update([...strokes.slice(0, -1), [...last, at(e)]]);
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
      >
        {strokes.map((s, i) => (
          <path
            key={i}
            d={svgPath(s)}
            fill="none"
            stroke="#1c3a8a"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {!strokes.length ? (
          <text x="50%" y="50%" textAnchor="middle" fill="#94a3b8" fontSize={14}>
            Sign here
          </text>
        ) : null}
      </svg>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!strokes.length}
        onClick={() => update([])}
      >
        <Eraser /> Clear
      </Button>
    </div>
  );
}

export function SignatureDialog() {
  const open = useFillSign((s) => s.dialogOpen);
  const openDialog = useFillSign((s) => s.openDialog);
  const saved = useSignatures(open);
  const { create, remove } = useSignatureMutations();
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [text, setText] = useState("");
  const [padKey, setPadKey] = useState(0);

  const ready = mode === "draw" ? strokes.some((s) => s.length > 1) : text.trim().length > 0;

  const submit = () => {
    const body =
      mode === "draw"
        ? (() => {
            const n = normalizeStrokes(strokes);
            return {
              kind: "drawn" as const,
              strokes: n.strokes.map((s) => s.map(([u, v]): [number, number] => [u, v])),
              aspect_ratio: Math.round(n.aspectRatio * 100) / 100,
            };
          })()
        : {
            kind: "typed" as const,
            text: text.trim(),
            aspect_ratio:
              Math.round(Math.min(20, Math.max(2, text.trim().length * 0.55)) * 100) / 100,
          };
    create.mutate(body, {
      onSuccess: (sig) => {
        setStrokes([]);
        setText("");
        setPadKey((k) => k + 1);
        placeSignature(fromSaved(sig));
        toast.info("Click on the page where the signature goes");
      },
      onError: (e) => toast.error(errorMessage(e)),
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={openDialog}
      title="Your signature"
      description="Draw or type it once; it's saved for next time. Placed signatures become part of the exported PDF."
      className="w-[min(94vw,34rem)]"
    >
      <div className="mt-4 space-y-4">
        {saved.isPending ? (
          <Spinner label="Loading signatures" />
        ) : saved.data?.length ? (
          <section aria-label="Saved signatures" className="space-y-2">
            <h3 className="text-muted-foreground text-xs font-semibold uppercase">Saved</h3>
            <ul className="grid grid-cols-2 gap-2">
              {saved.data.map((s) => (
                <li
                  key={s.id}
                  className="border-border flex items-center gap-1 rounded-md border p-1"
                >
                  <button
                    type="button"
                    className="hover:bg-muted flex min-w-0 flex-1 justify-center rounded p-1"
                    aria-label={`Use ${s.kind} signature${s.text ? ` “${s.text}”` : ""}`}
                    onClick={() => {
                      placeSignature(fromSaved(s));
                      toast.info("Click on the page where the signature goes");
                    }}
                  >
                    <SignaturePreview sig={fromSaved(s)} />
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Delete saved signature"
                    onClick={() =>
                      remove.mutate(s.id, { onError: (e) => toast.error(errorMessage(e)) })
                    }
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div role="tablist" aria-label="How to sign" className="flex gap-1">
          {(["draw", "type"] as const).map((m) => (
            <Button
              key={m}
              role="tab"
              aria-selected={mode === m}
              size="sm"
              variant={mode === m ? "default" : "ghost"}
              onClick={() => setMode(m)}
            >
              {m === "draw" ? "Draw" : "Type"}
            </Button>
          ))}
        </div>
        {mode === "draw" ? (
          <DrawPad key={padKey} onChange={setStrokes} />
        ) : (
          <div className="space-y-2">
            <Input
              aria-label="Type your name"
              placeholder="Your full name"
              maxLength={100}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div
              className="border-border flex h-20 items-center justify-center rounded-md border bg-white text-3xl text-[#1c3a8a] italic"
              style={{ fontFamily: SCRIPT }}
              aria-hidden
            >
              {text.trim() || "Your name"}
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => openDialog(false)}>
            Cancel
          </Button>
          <Button disabled={!ready || create.isPending} onClick={submit}>
            Save and place
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
