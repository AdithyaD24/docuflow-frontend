/**
 * Browser → S3 uploads (spec §7, §12): bytes go straight to storage through presigned URLs.
 * Small files use one PUT; large files use multipart with parallel parts. Each part is retried,
 * and a retry of the whole upload reuses the parts already stored while the plan's URLs are
 * still valid (DECISIONS F-006).
 */
import type { UploadPlan } from "./types";

export interface PutResult {
  etag: string | null;
}

/** PUT a blob with progress. The default uses XHR, which (unlike fetch) reports upload progress. */
export type PutBlob = (
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress: (loaded: number) => void,
  signal: AbortSignal,
) => Promise<PutResult>;

export class UploadError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Network errors and 5xx are worth retrying; 4xx and misconfiguration are not. */
    readonly retryable: boolean = status === 0 || status >= 500,
  ) {
    super(message);
    this.name = "UploadError";
  }
}

export const xhrPut: PutBlob = (url, body, headers, onProgress, signal) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve({ etag: xhr.getResponseHeader("ETag") });
      else reject(new UploadError(`Storage answered ${xhr.status}`, xhr.status));
    };
    xhr.onerror = () => reject(new UploadError("Network error during upload", 0));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });

export interface CompletedPart {
  part_number: number;
  etag: string;
}

export interface TransferState {
  plan: UploadPlan;
  /** When the plan's URLs stop working (ms since epoch). */
  expiresAt: number;
  done: Map<number, string>;
}

export interface TransferOptions {
  put?: PutBlob;
  concurrency?: number;
  partRetries?: number;
  onProgress?: (loaded: number, total: number) => void;
  sleep?: (ms: number) => Promise<void>;
  signal: AbortSignal;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function planIsReusable(state: TransferState | null, now: number = Date.now()): boolean {
  // Leave a minute of slack so a resumed transfer doesn't hit expiry midway.
  return state !== null && state.expiresAt - 60_000 > now;
}

/** Upload the file's bytes according to the plan. Resolves with the parts to complete with. */
export async function transfer(
  file: Blob,
  state: TransferState,
  opts: TransferOptions,
): Promise<CompletedPart[] | null> {
  const put = opts.put ?? xhrPut;
  const sleep = opts.sleep ?? wait;
  const retries = opts.partRetries ?? 3;
  const total = file.size;
  const { plan } = state;

  if (plan.method === "PUT") {
    if (!plan.url) throw new UploadError("Upload plan has no URL", 0);
    await put(plan.url, file, plan.headers ?? {}, (n) => opts.onProgress?.(n, total), opts.signal);
    opts.onProgress?.(total, total);
    return null;
  }

  const partSize = plan.part_size ?? 0;
  if (!partSize || !plan.parts?.length) throw new UploadError("Upload plan has no parts", 0);
  const loaded = new Map<number, number>();
  for (const n of state.done.keys()) {
    loaded.set(n, Math.min(partSize, total - (n - 1) * partSize));
  }
  const report = () =>
    opts.onProgress?.(
      [...loaded.values()].reduce((a, b) => a + b, 0),
      total,
    );
  report();

  const queue = plan.parts.filter((p) => !state.done.has(p.part_number));
  const worker = async () => {
    for (;;) {
      const part = queue.shift();
      if (!part) return;
      const start = (part.part_number - 1) * partSize;
      const blob = file.slice(start, Math.min(start + partSize, total));
      for (let attempt = 0; ; attempt++) {
        try {
          const { etag } = await put(
            part.url,
            blob,
            {},
            (n) => {
              loaded.set(part.part_number, n);
              report();
            },
            opts.signal,
          );
          if (!etag) {
            throw new UploadError(
              "Storage did not expose the part ETag (check bucket CORS)",
              0,
              false,
            );
          }
          state.done.set(part.part_number, etag);
          loaded.set(part.part_number, blob.size);
          report();
          break;
        } catch (err) {
          const retryable = err instanceof UploadError && err.retryable && !opts.signal.aborted;
          if (!retryable || attempt >= retries) throw err;
          loaded.set(part.part_number, 0);
          await sleep(500 * 2 ** attempt);
        }
      }
    }
  };
  const workers = Array.from({ length: Math.min(opts.concurrency ?? 4, queue.length) }, worker);
  await Promise.all(workers);
  return [...state.done.entries()]
    .sort(([a], [b]) => a - b)
    .map(([part_number, etag]) => ({ part_number, etag }));
}
