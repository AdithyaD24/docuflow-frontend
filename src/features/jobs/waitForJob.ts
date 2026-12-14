/**
 * Wait for a background job to finish: realtime `job.*` events when connected (`job.watch`),
 * with polling of `GET /jobs/{id}` as the fallback and the source of truth (frontend F-027).
 */
import type { ServerMessage } from "@/lib/realtime";

import type { JobOut } from "../documents/types";

export type Job = JobOut;

/** The part of the realtime client this needs (a fake in tests). */
export interface JobEvents {
  on(type: string, handler: (msg: ServerMessage) => void): () => void;
  watchJob(jobId: string): () => void;
}

export interface WaitOptions {
  fetchJob: (jobId: string) => Promise<Job>;
  events?: JobEvents | null;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
  /** Poll delays in ms; the last one repeats. Events wake the poller early. */
  delays?: readonly number[];
}

const TERMINAL = new Set<Job["status"]>(["succeeded", "failed", "cancelled"]);
const DELAYS = [700, 1500, 3000, 5000] as const;

export function isTerminal(job: Job): boolean {
  return TERMINAL.has(job.status);
}

export async function waitForJob(jobId: string, options: WaitOptions): Promise<Job> {
  const { fetchJob, events, onProgress, signal } = options;
  const delays = options.delays ?? DELAYS;
  let wake: (() => void) | null = null;
  const offs: (() => void)[] = [];
  if (events) {
    offs.push(events.watchJob(jobId));
    for (const type of ["job.progress", "job.completed", "job.failed"]) {
      offs.push(
        events.on(type, (msg) => {
          if (msg.data.job_id !== jobId) return;
          if (typeof msg.data.progress === "number") onProgress?.(msg.data.progress);
          if (type !== "job.progress") wake?.();
        }),
      );
    }
  }
  try {
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw new DOMException("Stopped waiting for the job", "AbortError");
      const job = await fetchJob(jobId);
      if (isTerminal(job)) return job;
      onProgress?.(job.progress);
      const delay = delays[Math.min(attempt, delays.length - 1)] ?? 3000;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, delay);
        function done() {
          clearTimeout(timer);
          wake = null;
          signal?.removeEventListener("abort", done);
          resolve();
        }
        wake = done;
        signal?.addEventListener("abort", done);
      });
    }
  } finally {
    for (const off of offs) off();
  }
}
