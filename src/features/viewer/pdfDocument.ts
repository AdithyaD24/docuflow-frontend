/**
 * Opens a document with PDF.js over our refreshing range source (spec §12: range requests,
 * disableAutoFetch, linearized files → page 1 fast). PDF.js runs its parser in a web worker.
 */
import {
  getDocument,
  GlobalWorkerOptions,
  PDFDataRangeTransport,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

import { RangeSource, type ViewSourceProvider } from "./rangeSource";

GlobalWorkerOptions.workerSrc = workerUrl;

/** Small files are fetched whole: one request beats many range round trips. */
const WHOLE_FILE_BYTES = 2 * 1024 * 1024;
/** First request: enough for the linearization dictionary, first-page objects and xref hints. */
const INITIAL_BYTES = 256 * 1024;
const CHUNK_BYTES = 256 * 1024;
const ASSETS = `${import.meta.env.BASE_URL}pdfjs/`;

class RefreshingRangeTransport extends PDFDataRangeTransport {
  private readonly controller = new AbortController();

  constructor(
    length: number,
    initialData: Uint8Array,
    private readonly source: RangeSource,
    private readonly onError: (error: unknown) => void,
  ) {
    super(length, initialData);
  }

  override requestDataRange(begin: number, end: number): void {
    this.source.fetchRange(begin, end, this.controller.signal).then(
      (chunk) => {
        if (this.controller.signal.aborted) return;
        try {
          this.onDataRange(begin, chunk);
        } catch {
          // PDF.js already cancelled this range reader; nothing to deliver to.
        }
      },
      (error: unknown) => {
        if (!this.controller.signal.aborted) this.onError(error);
      },
    );
  }

  override abort(): void {
    this.controller.abort();
  }
}

export interface OpenedDocument {
  task: PDFDocumentLoadingTask;
  versionNumber: number | null;
  /** Rejects if fetching bytes fails after retries (PDF.js would otherwise wait forever). */
  failed: Promise<never>;
}

const COMMON = {
  cMapUrl: `${ASSETS}cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${ASSETS}standard_fonts/`,
  wasmUrl: `${ASSETS}wasm/`,
  iccUrl: `${ASSETS}iccs/`,
  enableXfa: false,
  // We implement the transport; PDF.js must not fetch on its own.
  disableAutoFetch: true,
  disableStream: true,
  rangeChunkSize: CHUNK_BYTES,
} as const;

export async function openDocument(
  provider: ViewSourceProvider,
  signal: AbortSignal,
): Promise<OpenedDocument> {
  const source = new RangeSource(provider);
  await source.renew(signal);
  let fail: (e: unknown) => void = () => undefined;
  const failed = new Promise<never>((_, reject) => {
    fail = reject;
  });
  failed.catch(() => undefined); // observed by the caller via Promise.race

  const knownLength = source.length;
  if (knownLength !== null && knownLength <= WHOLE_FILE_BYTES) {
    const data = await source.fetchRange(0, knownLength, signal);
    return { task: getDocument({ ...COMMON, data }), versionNumber: source.versionNumber, failed };
  }
  const first = await source.fetchRange(0, INITIAL_BYTES, signal);
  const length = source.length ?? first.byteLength;
  if (first.byteLength >= length) {
    return {
      task: getDocument({ ...COMMON, data: first }),
      versionNumber: source.versionNumber,
      failed,
    };
  }
  const transport = new RefreshingRangeTransport(length, first, source, fail);
  return {
    task: getDocument({ ...COMMON, range: transport }),
    versionNumber: source.versionNumber,
    failed,
  };
}

export type { PDFDocumentProxy };
