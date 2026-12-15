import { describe, expect, it } from "vitest";

import { answerParts, findText } from "./citations";
import { fieldsProblem } from "./fields";
import { fieldsOf, suggestionsOf, summaryOf } from "./results";
import { parseSse } from "./sse";

describe("parseSse", () => {
  it("parses complete events and keeps the unfinished tail", () => {
    const { events, rest } = parseSse(
      'event: delta\ndata: {"text":"Hi"}\n\n: ping\n\nevent: done\ndata: {}\n\nevent: del',
    );
    expect(events).toEqual([
      { event: "delta", data: '{"text":"Hi"}' },
      { event: "done", data: "{}" },
    ]);
    expect(rest).toBe("event: del");
  });

  it("handles CRLF and multi-line data", () => {
    const { events } = parseSse("data: a\r\ndata: b\r\n\r\n");
    expect(events).toEqual([{ event: "message", data: "a\nb" }]);
  });

  it("joins chunks split anywhere", () => {
    const first = parseSse("event: status\nda");
    expect(first.events).toEqual([]);
    const second = parseSse(first.rest + 'ta: {"state":"reading"}\n\n');
    expect(second.events).toEqual([{ event: "status", data: '{"state":"reading"}' }]);
  });
});

describe("answerParts", () => {
  const cite = (page: number, spans: number[][]) => ({ page, chunk_id: "c", snippet: "", spans });

  it("puts markers at span ends, before trailing spaces", () => {
    const content = "Notice is 30 days. Questions go to legal.";
    const parts = answerParts(content, [cite(2, [[0, 19]]), cite(3, [[19, 41]])]);
    expect(parts).toEqual([
      { kind: "text", text: "Notice is 30 days." },
      { kind: "cite", index: 1 },
      { kind: "text", text: " Questions go to legal." },
      { kind: "cite", index: 2 },
    ]);
  });

  it("returns plain text without citations and clamps bad spans", () => {
    expect(answerParts("Hello", [])).toEqual([{ kind: "text", text: "Hello" }]);
    expect(answerParts("Hi", [cite(1, [[0, 99]])])).toEqual([
      { kind: "text", text: "Hi" },
      { kind: "cite", index: 1 },
    ]);
    expect(answerParts("Hi", [{ page: 1, chunk_id: "c", snippet: "" }])).toEqual([
      { kind: "text", text: "Hi" },
    ]);
  });

  it("findText keeps the first words", () => {
    expect(findText("  one two\nthree four five six seven ")).toBe("one two three four five six");
  });
});

describe("fieldsProblem", () => {
  const f = (field: string) => ({ field, description: "" });
  it("validates names like the backend", () => {
    expect(fieldsProblem([f("")])).toBe("Add at least one field");
    expect(fieldsProblem([f("1abc")])).toMatch(/use letters/);
    expect(fieldsProblem([f("Amount"), f("amount")])).toBe("Field names must be unique");
    expect(fieldsProblem(Array.from({ length: 21 }, (_, i) => f(`f${String(i)}`)))).toMatch(
      /At most 20/,
    );
    expect(fieldsProblem([f("Amount due"), f("")])).toBeNull();
  });
});

describe("result readers", () => {
  it("reads summaries", () => {
    expect(summaryOf({ kind: "summary", summary: "S", truncated: true, pages_covered: 3 })).toEqual(
      { text: "S", truncated: true, pagesCovered: 3 },
    );
    expect(summaryOf({ kind: "extract" })).toBeNull();
    expect(summaryOf(null)).toBeNull();
  });

  it("reads fields and drops malformed rows", () => {
    expect(
      fieldsOf({
        kind: "extract",
        fields: [{ field: "Amount", value: "1,200 EUR", page: 3, quote: "q" }, { value: "x" }, 7],
      }),
    ).toEqual([{ field: "Amount", value: "1,200 EUR", page: 3, quote: "q" }]);
  });

  it("reads suggestions, needing at least one valid rect", () => {
    expect(
      suggestionsOf({
        suggestions: [
          { page_index: 0, text: "a@b.co", category: "email", reason: "", rects: [[1, 2, 3, 4]] },
          { page_index: 0, text: "no rects", rects: [[1, 2]] },
          { page_index: "0", text: "bad page", rects: [[1, 2, 3, 4]] },
        ],
      }),
    ).toEqual([
      { pageIndex: 0, text: "a@b.co", category: "email", reason: "", rects: [[1, 2, 3, 4]] },
    ]);
  });
});
