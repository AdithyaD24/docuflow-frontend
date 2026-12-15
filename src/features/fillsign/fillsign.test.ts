import { describe, expect, it } from "vitest";

import { findTerm, segments } from "../search/api";
import { mergeValues, valueOf, type FormData, type FormField } from "./api";
import { fieldLabel, fieldRect } from "./fields";
import { normalizeStrokes, signatureSize, strokesInRect } from "./signature";

function field(over: Partial<FormField> = {}): FormField {
  return {
    name: "full_name",
    type: "text",
    page_index: 0,
    rect: [72, 692, 300, 712],
    options: [],
    export_value: null,
    default_value: null,
    read_only: false,
    required: false,
    multiline: false,
    max_length: null,
    ...over,
  };
}

describe("normalizeStrokes", () => {
  it("fits strokes into the unit box keeping proportions", () => {
    const { strokes, aspectRatio } = normalizeStrokes([
      [
        [10, 10],
        [110, 30],
      ],
      [[60, 20]],
    ]);
    expect(aspectRatio).toBeCloseTo((100 + 8) / (20 + 8), 3);
    for (const s of strokes)
      for (const [u, v] of s) {
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    // The leftmost point sits at the margin, the rightmost at 1 - margin.
    const us = strokes.flat().map(([u]) => u);
    expect(Math.min(...us)).toBeCloseTo(4 / 108, 3);
    expect(Math.max(...us)).toBeCloseTo(104 / 108, 3);
  });

  it("handles an empty pad and a single dot", () => {
    expect(normalizeStrokes([])).toEqual({ strokes: [], aspectRatio: 3 });
    const dot = normalizeStrokes([[[5, 5]]]);
    expect(dot.strokes).toEqual([[[0.5, 0.5]]]);
  });

  it("keeps extreme shapes inside the API's ratio range (0.5..20)", () => {
    const flat = normalizeStrokes([
      [
        [0, 0],
        [1000, 1],
      ],
    ]).aspectRatio;
    const tall = normalizeStrokes([
      [
        [0, 0],
        [1, 1000],
      ],
    ]).aspectRatio;
    expect(flat).toBeGreaterThan(10);
    expect(flat).toBeLessThanOrEqual(20);
    expect(tall).toBeGreaterThanOrEqual(0.5);
    expect(tall).toBeLessThan(1);
  });
});

describe("strokesInRect", () => {
  it("maps u right and v down from the rect's top-left in PDF space", () => {
    expect(
      strokesInRect(
        [
          [
            [0, 0],
            [1, 1],
            [0.5, 0.5],
          ],
        ],
        [100, 200, 300, 260],
      ),
    ).toEqual([
      [
        [100, 260],
        [300, 200],
        [200, 230],
      ],
    ]);
  });
});

describe("signatureSize", () => {
  it("keeps the ratio with a readable minimum height", () => {
    expect(signatureSize(4)).toEqual([160, 40]);
    expect(signatureSize(20)).toEqual([160, 12]);
    expect(signatureSize(100)).toEqual([160, 12]);
  });
});

describe("form helpers", () => {
  it("labels fields readably", () => {
    expect(fieldLabel("full_name")).toBe("Full name");
    expect(fieldLabel("dateOfBirth")).toBe("Date of birth");
    expect(fieldLabel("  ")).toBe("Form field");
  });

  it("reads rects defensively", () => {
    expect(fieldRect(field())).toEqual([72, 692, 300, 712]);
    expect(fieldRect(field({ rect: [1] }))).toEqual([1, 0, 0, 0]);
  });

  it("prefers saved values over the file's own, and null clears", () => {
    const form: FormData = {
      document_id: "d",
      fields: [field({ default_value: "From file" })],
      values: {},
    };
    const f = field({ default_value: "From file" });
    expect(valueOf(form, f)).toBe("From file");
    expect(valueOf(mergeValues(form, { full_name: "Ada" }), f)).toBe("Ada");
    expect(valueOf(mergeValues(form, { full_name: null }), f)).toBeNull();
  });
});

describe("search snippets", () => {
  it("splits on highlight offsets", () => {
    expect(segments("the invoice total", [[4, 11]])).toEqual([
      { text: "the ", match: false },
      { text: "invoice", match: true },
      { text: " total", match: false },
    ]);
  });

  it("survives bad offsets", () => {
    const text = "abcdef";
    const out = segments(text, [
      [4, 2],
      [-5, 2],
      [1, 3],
      [5, 99],
    ]);
    expect(out.map((s) => s.text).join("")).toBe(text);
    expect(out.filter((s) => s.match).map((s) => s.text)).toEqual(["ab", "c", "f"]);
  });

  it("renders markup as text, never HTML", () => {
    const out = segments("<img src=x onerror=alert(1)>", []);
    expect(out).toEqual([{ text: "<img src=x onerror=alert(1)>", match: false }]);
  });

  it("turns a query into words for in-document find", () => {
    expect(findTerm('"zanzibar logistics" -draft OR invoice')).toBe("zanzibar logistics invoice");
  });
});
