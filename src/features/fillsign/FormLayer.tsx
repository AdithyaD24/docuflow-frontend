/**
 * AcroForm inputs over one page. Field rects are PDF points (backend D-062) and go through the
 * same transform as annotations, so inputs follow zoom and rotation. Values save per field:
 * checkboxes, radios and lists at once, text on blur or Enter.
 */
import { PenLine } from "lucide-react";
import { memo, useState } from "react";
import { toast } from "sonner";

import { pdfToViewportRect, type ViewportGeometry } from "@/lib/pdfCoords";
import { errorMessage } from "@/lib/problem";
import { cn } from "@/lib/utils";

import { useAnnotationEditor } from "../annotations/store";
import { useAuth } from "../auth/store";
import { useViewer } from "../viewer/store";
import {
  useForm,
  useSaveForm,
  valueOf,
  type FieldValue,
  type FormData,
  type FormField,
} from "./api";
import { fieldLabel, fieldRect } from "./fields";
import { useFillSign } from "./store";

const BOX =
  "absolute border border-sky-500/50 bg-sky-100/40 text-black outline-none focus:border-sky-600 focus:bg-white disabled:cursor-not-allowed disabled:bg-transparent disabled:border-transparent";

function TextField({
  field,
  value,
  disabled,
  style,
  onSave,
}: {
  field: FormField;
  value: FieldValue;
  disabled: boolean;
  style: React.CSSProperties;
  onSave: (v: FieldValue) => void;
}) {
  const saved = typeof value === "string" ? value : "";
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== saved) onSave(draft);
    setDraft(null);
  };
  const props = {
    "aria-label": fieldLabel(field.name),
    className: cn(BOX, "px-1"),
    style,
    disabled,
    value: draft ?? saved,
    maxLength: field.max_length ?? undefined,
    required: field.required,
    onBlur: commit,
  };
  return field.multiline ? (
    <textarea
      {...props}
      className={cn(props.className, "resize-none")}
      onChange={(e) => setDraft(e.target.value)}
    />
  ) : (
    <input
      {...props}
      type="text"
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setDraft(null);
      }}
    />
  );
}

function FormLayerImpl({
  documentId,
  pageIndex,
  vp,
}: {
  documentId: string;
  pageIndex: number;
  vp: ViewportGeometry;
}) {
  // Guests on a share link have no form API (read-only viewer): don't ask.
  const signedIn = useAuth((s) => s.status === "authenticated");
  const form = useForm(documentId, signedIn);
  const save = useSaveForm(documentId);
  const canFill = useAnnotationEditor((s) => s.can.sign);
  // What the user just picked, shown until the query cache hands back a new snapshot. Query
  // notifications are batched a tick later, and in between React would restore a controlled
  // checkbox or radio to its old state; React state set in the event applies at once.
  const [local, setLocal] = useState<{
    base: FormData | undefined;
    values: Record<string, FieldValue>;
  }>({ base: undefined, values: {} });
  const fields = form.data?.fields.filter((f) => f.page_index === pageIndex) ?? [];
  if (!form.data || !fields.length) return null;
  const data = form.data;
  const pending = local.base === data ? local.values : {};

  const put = (name: string, value: FieldValue) => {
    setLocal({ base: data, values: { ...pending, [name]: value } });
    save.save({ [name]: value }, { onError: (e) => toast.error(errorMessage(e)) });
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-[3]" data-form-layer>
      {fields.map((field, i) => {
        const [x0, y0, x1, y1] = pdfToViewportRect(fieldRect(field), vp);
        const height = y1 - y0;
        const style: React.CSSProperties = {
          left: x0,
          top: y0,
          width: x1 - x0,
          height,
          fontSize: Math.max(8, Math.min(16, height * 0.65)),
          pointerEvents: "auto",
        };
        const value = field.name in pending ? (pending[field.name] ?? null) : valueOf(data, field);
        const disabled = !canFill || field.read_only;
        const key = `${field.name}:${String(i)}`;
        switch (field.type) {
          case "text":
            return (
              <TextField
                key={key}
                field={field}
                value={value}
                disabled={disabled}
                style={style}
                onSave={(v) => put(field.name, v)}
              />
            );
          case "checkbox":
            return (
              <input
                key={key}
                type="checkbox"
                aria-label={fieldLabel(field.name)}
                className={cn(BOX, "m-0 accent-sky-700")}
                style={style}
                disabled={disabled}
                checked={value === true}
                onChange={(e) => put(field.name, e.target.checked)}
              />
            );
          case "radio":
            return (
              <input
                key={key}
                type="radio"
                name={`${documentId}:${field.name}`}
                aria-label={`${fieldLabel(field.name)}: ${field.export_value ?? ""}`}
                className={cn(BOX, "m-0 accent-sky-700")}
                style={style}
                disabled={disabled}
                checked={value !== null && value === field.export_value}
                onChange={() => put(field.name, field.export_value ?? null)}
              />
            );
          case "choice":
            return (
              <select
                key={key}
                aria-label={fieldLabel(field.name)}
                className={BOX}
                style={style}
                disabled={disabled}
                value={typeof value === "string" ? value : ""}
                onChange={(e) => put(field.name, e.target.value || null)}
              >
                <option value="">—</option>
                {field.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            );
          case "signature":
            return (
              <button
                key={key}
                type="button"
                aria-label={`Sign: ${fieldLabel(field.name)}`}
                className={cn(
                  BOX,
                  "flex items-center justify-center gap-1 border-dashed text-sky-800",
                )}
                style={style}
                disabled={!canFill}
                onClick={() => {
                  useViewer.getState().setGroup("fill-sign");
                  useFillSign.getState().openDialog(true);
                }}
              >
                <PenLine className="size-3" aria-hidden /> Sign here
              </button>
            );
        }
      })}
    </div>
  );
}

export const FormLayer = memo(FormLayerImpl);
