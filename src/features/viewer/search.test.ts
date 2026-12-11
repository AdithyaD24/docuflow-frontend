import { findInPage, normalizeText, runRect, type TextRun } from "./search";

const run = (str: string, x: number, y: number, width = str.length * 6): TextRun => ({
  str,
  transform: [12, 0, 0, 12, x, y],
  width,
  height: 12,
});

describe("normalizeText", () => {
  it("folds case, width and whitespace", () => {
    expect(normalizeText("Ｈello\n  World")).toBe("hello world");
    expect(normalizeText("Hello", true)).toBe("Hello");
  });
});

describe("findInPage", () => {
  const runs = [run("The quick brown fox", 72, 700), run("jumps over the lazy dog.", 72, 686)];

  it("finds case-insensitive matches with rects", () => {
    const hits = findInPage(0, runs, "the");
    expect(hits).toHaveLength(2);
    expect(hits[0]?.rects).toHaveLength(1);
    const [x0, , x1] = hits[0]?.rects[0] ?? [0, 0, 0, 0];
    expect(x0).toBeCloseTo(72);
    expect(x1).toBeCloseTo(72 + 18);
  });

  it("matches across runs (line breaks)", () => {
    const hits = findInPage(3, runs, "fox jumps");
    expect(hits).toHaveLength(1);
    expect(hits[0]?.pageIndex).toBe(3);
    expect(hits[0]?.rects).toHaveLength(2);
  });

  it("supports case-sensitive and whole-word search", () => {
    expect(findInPage(0, runs, "The", { caseSensitive: true })).toHaveLength(1);
    expect(findInPage(0, [run("other then the", 0, 0)], "the", { wholeWord: true })).toHaveLength(
      1,
    );
  });

  it("ignores empty queries", () => {
    expect(findInPage(0, runs, "   ")).toEqual([]);
  });

  it("finds overlapping matches", () => {
    expect(findInPage(0, [run("aaaa", 0, 0)], "aa")).toHaveLength(3);
  });
});

describe("runRect", () => {
  it("covers the glyph box of a horizontal run", () => {
    const [x0, y0, x1, y1] = runRect(run("abcd", 100, 500, 40), 1, 3);
    expect(x0).toBeCloseTo(110);
    expect(x1).toBeCloseTo(130);
    expect(y0).toBeLessThan(500);
    expect(y1).toBeGreaterThan(500);
  });

  it("rotates with vertical text", () => {
    const vertical: TextRun = {
      str: "ab",
      transform: [0, 12, -12, 0, 50, 50],
      width: 20,
      height: 12,
    };
    const [x0, y0, x1, y1] = runRect(vertical, 0, 2);
    expect(y1 - y0).toBeCloseTo(20);
    expect(x1 - x0).toBeCloseTo(12);
  });
});
