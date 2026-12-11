import { LruCache } from "./lru";

describe("LruCache", () => {
  it("evicts the least recently used entry", () => {
    const evicted: string[] = [];
    const c = new LruCache<string, number>(2, (_v, k) => evicted.push(k));
    c.set("a", 1);
    c.set("b", 2);
    c.get("a");
    c.set("c", 3);
    expect(evicted).toEqual(["b"]);
    expect(c.has("a")).toBe(true);
    expect(c.size).toBe(2);
  });

  it("releases replaced and cleared values", () => {
    const evicted: number[] = [];
    const c = new LruCache<string, number>(3, (v) => evicted.push(v));
    c.set("a", 1);
    c.set("a", 2);
    c.delete("a");
    c.set("b", 3);
    c.clear();
    expect(evicted).toEqual([1, 2, 3]);
    expect(c.size).toBe(0);
  });

  it("rejects a zero capacity", () => {
    expect(() => new LruCache(0)).toThrow();
  });
});
