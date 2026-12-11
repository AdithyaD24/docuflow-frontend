import { planIsReusable, transfer, UploadError, type PutBlob, type TransferState } from "./upload";
import type { UploadPlan } from "./types";

const signal = new AbortController().signal;
const file = new Blob([new Uint8Array(25)]);

function multipart(parts: number, partSize = 10): UploadPlan {
  return {
    document_id: "d1",
    method: "MULTIPART",
    expires_in: 3600,
    url: null,
    headers: {},
    upload_id: "u1",
    part_size: partSize,
    parts: Array.from({ length: parts }, (_, i) => ({
      part_number: i + 1,
      url: `https://s3/p${i + 1}`,
    })),
  };
}

const state = (plan: UploadPlan, done: [number, string][] = []): TransferState => ({
  plan,
  expiresAt: Date.now() + 3_600_000,
  done: new Map(done),
});

describe("transfer", () => {
  it("does a single PUT with the plan's headers", async () => {
    const put = vi.fn<PutBlob>((_u, b, _h, onProgress) => {
      onProgress(b.size);
      return Promise.resolve({ etag: '"x"' });
    });
    const progress = vi.fn();
    const plan: UploadPlan = {
      ...multipart(0),
      method: "PUT",
      url: "https://s3/put",
      headers: { "Content-Type": "application/pdf" },
    };
    expect(await transfer(file, state(plan), { put, signal, onProgress: progress })).toBeNull();
    expect(put.mock.calls[0]?.[0]).toBe("https://s3/put");
    expect(put.mock.calls[0]?.[2]).toEqual({ "Content-Type": "application/pdf" });
    expect(progress).toHaveBeenLastCalledWith(25, 25);
  });

  it("uploads parts with the right slices and returns sorted ETags", async () => {
    const sizes: Record<string, number> = {};
    const put: PutBlob = (url, body) => {
      sizes[url] = body.size;
      return Promise.resolve({ etag: `"e-${url.slice(-1)}"` });
    };
    const parts = await transfer(file, state(multipart(3)), { put, signal, concurrency: 2 });
    expect(sizes).toEqual({ "https://s3/p1": 10, "https://s3/p2": 10, "https://s3/p3": 5 });
    expect(parts).toEqual([
      { part_number: 1, etag: '"e-1"' },
      { part_number: 2, etag: '"e-2"' },
      { part_number: 3, etag: '"e-3"' },
    ]);
  });

  it("retries a failing part, then succeeds", async () => {
    let failures = 2;
    const put: PutBlob = (url) => {
      if (url.endsWith("p2") && failures-- > 0) return Promise.reject(new UploadError("boom", 503));
      return Promise.resolve({ etag: "e" });
    };
    const parts = await transfer(file, state(multipart(3)), {
      put,
      signal,
      sleep: () => Promise.resolve(),
    });
    expect(parts).toHaveLength(3);
  });

  it("does not retry client errors", async () => {
    const put: PutBlob = () => Promise.reject(new UploadError("forbidden", 403));
    await expect(transfer(file, state(multipart(3)), { put, signal })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("resumes: skips parts already stored and counts them as progress", async () => {
    const put = vi.fn<PutBlob>(() => Promise.resolve({ etag: "new" }));
    const progress = vi.fn();
    const parts = await transfer(
      file,
      state(multipart(3), [
        [1, "old1"],
        [2, "old2"],
      ]),
      {
        put,
        signal,
        onProgress: progress,
      },
    );
    expect(put).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenCalledWith(20, 25);
    expect(parts?.map((p) => p.etag)).toEqual(["old1", "old2", "new"]);
  });

  it("fails clearly when the ETag header is not exposed", async () => {
    const put: PutBlob = () => Promise.resolve({ etag: null });
    await expect(transfer(file, state(multipart(1)), { put, signal })).rejects.toThrow(/ETag/);
  });
});

describe("planIsReusable", () => {
  it("needs a plan with at least a minute left", () => {
    const now = 1_000_000;
    expect(planIsReusable(null, now)).toBe(false);
    expect(planIsReusable({ ...state(multipart(1)), expiresAt: now + 30_000 }, now)).toBe(false);
    expect(planIsReusable({ ...state(multipart(1)), expiresAt: now + 120_000 }, now)).toBe(true);
  });
});
