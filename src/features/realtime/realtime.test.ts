import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { describe as describeNote } from "../notifications/api";
import { annotationKeys } from "../annotations/api";
import type { Annotation } from "../annotations/types";
import { colorFor, peopleIn, toPeer, usePresence, type Peer } from "./presence";
import { applyAnnotationEvent, mergeAnnotations } from "./sync";

function ann(id: string, rev: number, extra: Partial<Annotation> = {}): Annotation {
  return {
    id,
    rev,
    document_id: "d",
    version_id: "v",
    page_index: 0,
    type: "highlight",
    geometry: { rects: [[0, 0, 1, 1]] },
    style: {},
    content: null,
    author: { id: "u", name: "U" },
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    deleted_at: null,
    ...extra,
  };
}

describe("mergeAnnotations", () => {
  it("applies newer revisions and new annotations, ignores stale and duplicate ones", () => {
    const items = [ann("a", 2), ann("b", 1)];
    const out = mergeAnnotations(items, [ann("a", 1), ann("a", 2), ann("b", 3), ann("c", 1)]);
    expect(out.map((a) => [a.id, a.rev])).toEqual([
      ["a", 2],
      ["b", 3],
      ["c", 1],
    ]);
    expect(out[0]).toBe(items[0]); // untouched entries keep identity
  });

  it("returns the same array when nothing changed", () => {
    const items = [ann("a", 2)];
    expect(mergeAnnotations(items, [ann("a", 2), { id: "zz", deleted: true }])).toBe(items);
  });

  it("removes tombstones unless the annotation was restored since", () => {
    const items = [ann("a", 2), ann("b", 5)];
    const out = mergeAnnotations(items, [
      { id: "a", rev: 3, deleted: true },
      { id: "b", rev: 4, deleted: true }, // older than the restore (rev 5)
    ]);
    expect(out.map((a) => a.id)).toEqual(["b"]);
    const delta = mergeAnnotations(out, [ann("b", 6, { deleted_at: "2026-01-02T00:00:00Z" })]);
    expect(delta).toEqual([]);
  });

  it("replaces a pending optimistic create with the server's copy", () => {
    const items = [ann("a", 0, { pending: true })];
    const out = mergeAnnotations(items, [ann("a", 1)]);
    expect(out[0]?.pending).toBeUndefined();
    expect(out[0]?.rev).toBe(1);
  });
});

describe("applyAnnotationEvent", () => {
  it("updates a loaded cache from live events and leaves unloaded ones alone", async () => {
    const qc = new QueryClient();
    const key = annotationKeys.list("d");
    applyAnnotationEvent(qc, "d", "annotation.created", { ...ann("x", 1) });
    expect(qc.getQueryData(key)).toBeUndefined();

    qc.setQueryData<Annotation[]>(key, [ann("a", 1)]);
    applyAnnotationEvent(qc, "d", "annotation.created", { ...ann("b", 1), style: null });
    applyAnnotationEvent(qc, "d", "annotation.updated", { ...ann("a", 2), content: "hi" });
    let items = qc.getQueryData<Annotation[]>(key) ?? [];
    expect(items.map((a) => [a.id, a.rev, a.content])).toEqual([
      ["a", 2, "hi"],
      ["b", 1, null],
    ]);
    expect(items[1]?.style).toEqual({});
    applyAnnotationEvent(qc, "d", "annotation.deleted", { id: "a", rev: 3 });
    items = qc.getQueryData<Annotation[]>(key) ?? [];
    expect(items.map((a) => a.id)).toEqual(["b"]);

    applyAnnotationEvent(qc, "d", "annotations.imported", { count: 3 });
    await Promise.resolve();
    expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
  });
});

describe("presence", () => {
  const peer = (connectionId: string, id: string, name: string, page: number | null): Peer => ({
    connectionId,
    user: { id, name },
    page,
    cursor: null,
  });

  it("parses wire entries defensively", () => {
    expect(
      toPeer({
        connection_id: "c",
        user: { id: "u", name: "Ada" },
        page: 2,
        cursor: { x: 1, y: 2 },
      }),
    ).toEqual({
      connectionId: "c",
      user: { id: "u", name: "Ada" },
      page: 2,
      cursor: { x: 1, y: 2 },
    });
    expect(toPeer({ connection_id: "c", user: { id: "u" }, cursor: { x: "1" } })).toEqual({
      connectionId: "c",
      user: { id: "u", name: "Someone" },
      page: null,
      cursor: null,
    });
    expect(toPeer(null)).toBeNull();
    expect(toPeer({ user: { id: "u" } })).toBeNull();
  });

  it("collapses a person's tabs into one avatar, sorted by name", () => {
    const room = {
      c1: peer("c1", "u2", "Zed", null),
      c2: peer("c2", "u1", "Ada", null),
      c3: peer("c3", "u2", "Zed", 4),
    };
    expect(peopleIn(room).map((p) => [p.user.name, p.page])).toEqual([
      ["Ada", null],
      ["Zed", 4],
    ]);
    expect(peopleIn(undefined)).toEqual([]);
  });

  it("keeps rooms per document", () => {
    const s = usePresence.getState();
    s.reset("d", [peer("c1", "u1", "Ada", 0)]);
    s.upsert("d", peer("c2", "u2", "Bob", 1));
    s.remove("d", "c1");
    s.remove("d", "missing");
    expect(Object.keys(usePresence.getState().rooms.d ?? {})).toEqual(["c2"]);
    s.clear("d");
    s.clear("d");
    expect(usePresence.getState().rooms.d).toBeUndefined();
  });

  it("gives everyone a stable color", () => {
    expect(colorFor("abc")).toBe(colorFor("abc"));
    expect(colorFor("abc")).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("notification text", () => {
  it("describes known types and links to the right place", () => {
    expect(
      describeNote({
        type: "comment.mention",
        payload: {
          actor: { name: "Ada" },
          document_name: "Contract.pdf",
          document_id: "d 1",
          thread_id: "t1",
          excerpt: "please check",
        },
      }),
    ).toEqual({
      title: "Ada mentioned you in Contract.pdf",
      detail: "please check",
      href: "/d/d%201?thread=t1",
    });
    expect(
      describeNote({
        type: "workspace.member_added",
        payload: {
          actor: { name: "Ada" },
          workspace_name: "Legal",
          workspace_id: "w",
          role: "editor",
        },
      }),
    ).toEqual({ title: "Ada added you to Legal", detail: "Role: editor", href: "/?workspace=w" });
    expect(describeNote({ type: "document.failed", payload: { name: "x.pdf" } }).title).toBe(
      "x.pdf couldn't be processed",
    );
    expect(describeNote({ type: "document.quarantined", payload: {} }).title).toBe(
      "A document was blocked by the malware scan",
    );
    expect(describeNote({ type: "share.new_thing", payload: { document_id: "d" } })).toEqual({
      title: "share new thing",
      detail: null,
      href: "/d/d",
    });
  });
});
