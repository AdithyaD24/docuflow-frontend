/**
 * Fetches byte ranges of a document through short-lived presigned URLs (DECISIONS F-005).
 *
 * The API hands out 5-minute URLs (backend D-038). A long viewing session outlives several of
 * them, so before each request this source renews a URL that is about to expire, and when
 * storage still answers 403 (clock skew, revoked URL) it renews once and retries.
 */

export interface ViewSource {
  url: string;
  expires_in: number;
  version_number: number;
  size_bytes: number | null;
}

export type ViewSourceProvider = (signal?: AbortSignal) => Promise<ViewSource>;

export class RangeFetchError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "RangeFetchError";
  }
}

export interface RangeSourceOptions {
  /** Renew this many ms before the URL's expiry. */
  renewMarginMs?: number;
  /** Retries for network errors and 5xx (with exponential backoff). */
  retries?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class RangeSource {
  private current: { url: string; expiresAt: number; version: number } | null = null;
  private renewing: Promise<void> | null = null;
  /** Total size in bytes, once known (from the API or a Content-Range header). */
  length: number | null = null;

  private readonly renewMarginMs: number;
  private readonly retries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly provider: ViewSourceProvider,
    options: RangeSourceOptions = {},
  ) {
    this.renewMarginMs = options.renewMarginMs ?? 20_000;
    this.retries = options.retries ?? 2;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? defaultSleep;
  }

  get versionNumber(): number | null {
    return this.current?.version ?? null;
  }

  /** Fetch a fresh URL now (single flight). */
  async renew(signal?: AbortSignal): Promise<void> {
    this.renewing ??= (async () => {
      try {
        const src = await this.provider(signal);
        this.current = {
          url: src.url,
          expiresAt: this.now() + src.expires_in * 1000,
          version: src.version_number,
        };
        if (src.size_bytes != null) this.length ??= src.size_bytes;
      } finally {
        this.renewing = null;
      }
    })();
    return this.renewing;
  }

  private async url(signal?: AbortSignal): Promise<string> {
    if (!this.current || this.current.expiresAt - this.renewMarginMs <= this.now()) {
      await this.renew(signal);
    }
    if (!this.current) throw new RangeFetchError("No view URL", 0);
    return this.current.url;
  }

  /** Bytes [begin, end) of the document. */
  async fetchRange(begin: number, end: number, signal?: AbortSignal): Promise<Uint8Array> {
    if (end <= begin) return new Uint8Array(0);
    let renewedFor403 = false;
    for (let attempt = 0; ; attempt++) {
      const url = await this.url(signal);
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          headers: { Range: `bytes=${begin}-${end - 1}` },
          signal: signal ?? null,
          credentials: "omit",
        });
      } catch (err) {
        if (signal?.aborted) throw err;
        if (attempt >= this.retries) throw new RangeFetchError("Network error", 0);
        await this.sleep(250 * 2 ** attempt);
        continue;
      }
      if (res.status === 403 && !renewedFor403) {
        renewedFor403 = true;
        await this.renew(signal);
        attempt -= 1;
        continue;
      }
      if (res.status >= 500 && attempt < this.retries) {
        await this.sleep(250 * 2 ** attempt);
        continue;
      }
      if (res.status === 206) {
        this.learnLength(res.headers.get("Content-Range"));
        return new Uint8Array(await res.arrayBuffer());
      }
      if (res.status === 200) {
        // The server ignored Range: take the slice we asked for.
        const all = new Uint8Array(await res.arrayBuffer());
        this.length ??= all.byteLength;
        return all.slice(begin, end);
      }
      throw new RangeFetchError(`Storage answered ${res.status}`, res.status);
    }
  }

  private learnLength(contentRange: string | null): void {
    const total = contentRange?.match(/\/(\d+)\s*$/)?.[1];
    if (total) this.length = Number(total);
  }
}
