import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { useMentionable } from "./api";
import { encodeMentions, insertMention, mentionQuery, type Person } from "./mentions";

interface Props {
  documentId: string;
  placeholder: string;
  submitLabel: string;
  autoFocus?: boolean;
  onSubmit: (body: string) => Promise<boolean>;
  onCancel?: () => void;
}

/** Comment composer with an @mention picker (people who can open the document). */
export function MentionInput({
  documentId,
  placeholder,
  submitLabel,
  autoFocus,
  onSubmit,
  onCancel,
}: Props) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Person[]>([]);
  const [query, setQuery] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const people = useMentionable(documentId, query ? query.query : null);
  const options = query ? (people.data ?? []) : [];
  const listId = `mentions-${documentId}`;

  const track = (value: string, caret: number) => {
    setText(value);
    setQuery(mentionQuery(value, caret));
    setActive(0);
  };

  const choose = (p: Person) => {
    const el = ref.current;
    if (!el || !query) return;
    const next = insertMention(text, query.start, el.selectionStart, p.name);
    setText(next.text);
    setPicked((list) => [...list, { id: p.id, name: p.name }]);
    setQuery(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  const submit = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    const ok = await onSubmit(encodeMentions(text, picked));
    setSending(false);
    if (ok) {
      setText("");
      setPicked([]);
    }
  };

  return (
    <div className="relative">
      <textarea
        ref={ref}
        aria-label={placeholder}
        placeholder={placeholder}
        rows={2}
        autoFocus={autoFocus}
        value={text}
        role="combobox"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        className="border-border bg-background focus-visible:ring-ring w-full resize-y rounded-md border p-2 text-sm outline-none focus-visible:ring-2"
        onChange={(e) => track(e.target.value, e.target.selectionStart)}
        onKeyDown={(e) => {
          e.stopPropagation(); // keep viewer shortcuts out of the composer
          const pick = options[active];
          if (options.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((active + step + options.length) % options.length);
          } else if (pick && (e.key === "Enter" || e.key === "Tab")) {
            e.preventDefault();
            choose(pick);
          } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void submit();
          } else if (e.key === "Escape") {
            if (query) setQuery(null);
            else onCancel?.();
          }
        }}
      />
      {options.length ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="People to mention"
          className="bg-popover border-border absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-md border p-1 shadow-md"
        >
          {options.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === active}
              className={cn(
                "cursor-pointer rounded px-2 py-1 text-sm",
                i === active && "bg-accent text-accent-foreground",
              )}
              onPointerDown={(e) => {
                e.preventDefault();
                choose(p);
              }}
            >
              <span className="font-medium">{p.name}</span>{" "}
              <span className="text-muted-foreground">{p.email}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-1 flex justify-end gap-1">
        {onCancel ? (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button size="sm" disabled={!text.trim() || sending} onClick={() => void submit()}>
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}
