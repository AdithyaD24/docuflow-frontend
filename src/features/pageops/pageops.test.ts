import { describe, expect, it, vi } from "vitest";

import type { ServerMessage } from "@/lib/realtime";

import { waitForJob, type Job, type JobEvents } from "../jobs/waitForJob";
import { createdDocuments } from "./api";
import {
  initialTiles,
  isDirty,
  move,
  normalize,
  rotate,
  selectedPages,
  toggleDeleted,
  toPlan,
} from "./organize";

vi.mock("@/lib/api", () => ({ api: {}, unwrap: vi.fn() }));

describe("organize model", () => {
  it("starts clean and builds the plan from moves, rotations and deletions", () => {
    let tiles = initialTiles(4);
    expect(isDirty(tiles)).toBe(false);
    tiles = move(tiles, "4", "1");
    tiles = rotate(tiles, new Set(["4"]), 90);
    tiles = toggleDeleted(tiles, new Set(["2", "3"]));
    expect(isDirty(tiles)).toBe(true);
    expect(toPlan(tiles)).toEqual([
      { page: 4, rotate: 90 },
      { page: 1, rotate: 0 },
    ]);
  });

  it("normalizes rotation and toggles deletion as a group", () => {
    expect(normalize(-90)).toBe(270);
    expect(normalize(450)).toBe(90);
    let tiles = rotate(initialTiles(2), new Set(["1"]), -90);
    expect(tiles[0]?.rotate).toBe(270);
    tiles = rotate(tiles, new Set(["1"]), 90);
    expect(isDirty(tiles)).toBe(false);
    tiles = toggleDeleted(tiles, new Set(["1"]));
    expect(tiles[0]?.deleted).toBe(true);
    tiles = toggleDeleted(tiles, new Set(["1", "2"]));
    expect(tiles.every((t) => t.deleted)).toBe(true);
    expect(toPlan(tiles)).toBeNull();
    tiles = toggleDeleted(tiles, new Set(["1", "2"]));
    expect(tiles.some((t) => t.deleted)).toBe(false);
  });

  it("ignores unknown or same-place moves and lists selections in page order", () => {
    const tiles = initialTiles(3);
    expect(move(tiles, "1", "1")).toBe(tiles);
    expect(move(tiles, "9", "1")).toBe(tiles);
    expect(selectedPages(move(tiles, "3", "1"), new Set(["3", "1"]))).toEqual([1, 3]);
  });
});

function job(status: Job["status"], extra: Partial<Job> = {}): Job {
  return {
    id: "j1",
    job_type: "organize",
    status,
    progress: status === "succeeded" ? 100 : 10,
    document_id: "d1",
    result: null,
    error: null,
    created_at: "2026-12-14T00:00:00Z",
    started_at: null,
    finished_at: null,
    ...extra,
  };
}

class FakeEvents implements JobEvents {
  handlers = new Map<string, ((m: ServerMessage) => void)[]>();
  watched: string[] = [];
  on(type: string, handler: (m: ServerMessage) => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
    return () =>
      this.handlers.set(
        type,
        (this.handlers.get(type) ?? []).filter((h) => h !== handler),
      );
  }
  watchJob(id: string) {
    this.watched.push(id);
    return () => {
      this.watched = this.watched.filter((w) => w !== id);
    };
  }
  emit(type: string, data: Record<string, unknown>) {
    for (const h of this.handlers.get(type) ?? []) h({ v: 1, type, data });
  }
}

describe("waitForJob", () => {
  it("polls until the job is terminal", async () => {
    const fetchJob = vi
      .fn<(id: string) => Promise<Job>>()
      .mockResolvedValueOnce(job("queued"))
      .mockResolvedValueOnce(job("running"))
      .mockResolvedValueOnce(job("succeeded"));
    const progress: number[] = [];
    const done = await waitForJob("j1", {
      fetchJob,
      delays: [1],
      onProgress: (p) => progress.push(p),
    });
    expect(done.status).toBe("succeeded");
    expect(fetchJob).toHaveBeenCalledTimes(3);
    expect(progress).toEqual([10, 10]);
  });

  it("wakes up on a realtime event and cleans up its subscriptions", async () => {
    const events = new FakeEvents();
    const fetchJob = vi
      .fn<(id: string) => Promise<Job>>()
      .mockResolvedValueOnce(job("running"))
      .mockResolvedValueOnce(job("failed", { error: "nope" }));
    const progress: number[] = [];
    const waiting = waitForJob("j1", {
      fetchJob,
      events,
      delays: [60_000],
      onProgress: (p) => progress.push(p),
    });
    await vi.waitFor(() => expect(fetchJob).toHaveBeenCalledTimes(1));
    expect(events.watched).toEqual(["j1"]);
    events.emit("job.progress", { job_id: "other", progress: 50 });
    events.emit("job.progress", { job_id: "j1", progress: 55 });
    events.emit("job.failed", { job_id: "j1" });
    const done = await waiting;
    expect(done.error).toBe("nope");
    expect(progress).toContain(55);
    expect(progress).not.toContain(50);
    expect(events.watched).toEqual([]);
    expect([...events.handlers.values()].every((h) => h.length === 0)).toBe(true);
  });

  it("stops when aborted", async () => {
    const controller = new AbortController();
    const fetchJob = vi.fn<(id: string) => Promise<Job>>().mockResolvedValue(job("running"));
    const waiting = waitForJob("j1", { fetchJob, delays: [60_000], signal: controller.signal });
    await vi.waitFor(() => expect(fetchJob).toHaveBeenCalled());
    controller.abort();
    await expect(waiting).rejects.toThrow("Stopped waiting");
  });
});

describe("createdDocuments", () => {
  it("reads well-formed entries only", () => {
    expect(
      createdDocuments(
        job("succeeded", {
          result: { documents: [{ document_id: "a", name: "A.pdf" }, { name: "broken" }, 3] },
        }),
      ),
    ).toEqual([{ document_id: "a", name: "A.pdf" }]);
    expect(createdDocuments(job("succeeded"))).toEqual([]);
  });
});
