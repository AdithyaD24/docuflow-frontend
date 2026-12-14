import { describe, expect, it } from "vitest";

import {
  EMPTY_HISTORY,
  record,
  redoOp,
  takeRedo,
  takeUndo,
  undoOp,
  type Snapshot,
} from "./history";
import { encodeMentions, insertMention, mentionQuery, segments } from "./mentions";

const before: Snapshot = { geometry: { rect: [0, 0, 1, 1] }, style: {}, content: null };
const after: Snapshot = { geometry: { rect: [5, 5, 6, 6] }, style: {}, content: "x" };

describe("history", () => {
  it("undoes and redoes in order, and new actions clear redo", () => {
    let h = record(EMPTY_HISTORY, { kind: "create", id: "a" });
    h = record(h, { kind: "update", id: "a", before, after });
    const undone = takeUndo(h);
    expect(undone?.[0].kind).toBe("update");
    h = undone?.[1] ?? h;
    expect(h.future).toHaveLength(1);
    const redone = takeRedo(h);
    expect(redone?.[0].kind).toBe("update");
    h = record(undone?.[1] ?? h, { kind: "delete", id: "a" });
    expect(h.future).toEqual([]);
    expect(takeRedo(h)).toBeNull();
    expect(takeUndo(EMPTY_HISTORY)).toBeNull();
  });

  it("is bounded", () => {
    let h = EMPTY_HISTORY;
    for (let i = 0; i < 10; i++) h = record(h, { kind: "create", id: String(i) }, 3);
    expect(h.past.map((e) => e.id)).toEqual(["7", "8", "9"]);
  });

  it("maps entries to the server calls that reverse or replay them", () => {
    expect(undoOp({ kind: "create", id: "a" })).toEqual({ op: "delete", id: "a" });
    expect(redoOp({ kind: "create", id: "a" })).toEqual({ op: "restore", id: "a" });
    expect(undoOp({ kind: "delete", id: "a" })).toEqual({ op: "restore", id: "a" });
    expect(redoOp({ kind: "delete", id: "a" })).toEqual({ op: "delete", id: "a" });
    expect(undoOp({ kind: "update", id: "a", before, after })).toEqual({
      op: "patch",
      id: "a",
      to: before,
    });
    expect(redoOp({ kind: "update", id: "a", before, after })).toEqual({
      op: "patch",
      id: "a",
      to: after,
    });
  });
});

const ADA = { id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", name: "Ada" };
const ADA_L = { id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c", name: "Ada L" };

describe("mentions", () => {
  it("splits stored bodies into text and mentions", () => {
    expect(segments(`hi @[Ada](user:${ADA.id}), ok`)).toEqual([
      { text: "hi " },
      { mention: ADA },
      { text: ", ok" },
    ]);
    expect(segments("plain")).toEqual([{ text: "plain" }]);
  });

  it("encodes picked people, longest name first, leaving others alone", () => {
    const out = encodeMentions("@Ada L and @Ada, not me@Ada or @Adam", [ADA, ADA_L, ADA]);
    expect(out).toBe(`@[Ada L](user:${ADA_L.id}) and @[Ada](user:${ADA.id}), not me@Ada or @Adam`);
    expect(segments(out).filter((s) => "mention" in s)).toHaveLength(2);
  });

  it("finds the query being typed and inserts the pick", () => {
    expect(mentionQuery("hello @Ad", 9)).toEqual({ start: 6, query: "Ad" });
    expect(mentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionQuery("mail@x", 6)).toBeNull();
    expect(insertMention("hello @Ad!", 6, 9, "Ada L")).toEqual({
      text: "hello @Ada L !",
      caret: 13,
    });
  });
});
