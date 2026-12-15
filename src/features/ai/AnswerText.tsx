import { answerParts, type Citation } from "./citations";
import { showSource } from "./nav";

/** An answer with numbered citation markers; each marker jumps to its page. */
export function AnswerText({ content, citations }: { content: string; citations: Citation[] }) {
  return (
    <p className="text-sm leading-relaxed whitespace-pre-wrap">
      {answerParts(content, citations).map((part, i) => {
        if (part.kind === "text") return <span key={i}>{part.text}</span>;
        const cite = citations[part.index - 1];
        if (!cite) return null;
        return (
          <button
            key={i}
            type="button"
            className="bg-primary/10 text-primary hover:bg-primary/20 mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded px-1 align-super text-[10px] font-semibold"
            aria-label={`Source ${String(part.index)}: page ${String(cite.page)}`}
            title={cite.snippet}
            onClick={() => showSource(cite.page, cite.snippet)}
          >
            {part.index}
          </button>
        );
      })}
    </p>
  );
}

export function SourceList({ citations }: { citations: Citation[] }) {
  if (!citations.length) return null;
  return (
    <ol className="mt-2 space-y-1" aria-label="Sources">
      {citations.map((c, i) => (
        <li key={c.chunk_id}>
          <button
            type="button"
            className="hover:bg-accent flex w-full items-start gap-2 rounded px-1.5 py-1 text-left text-xs"
            onClick={() => showSource(c.page, c.snippet)}
          >
            <span className="text-primary shrink-0 font-semibold">
              {i + 1}. p. {c.page}
            </span>
            <span className="text-muted-foreground line-clamp-2">{c.snippet}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}
