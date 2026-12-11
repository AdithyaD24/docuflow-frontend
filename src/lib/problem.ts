import type { components } from "@/types/api";

export type Problem = components["schemas"]["Problem"];

/** An RFC 7807 error from the API (or a network failure, with status 0). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly problem: Problem | null;

  constructor(status: number, problem: Problem | null, fallback?: string) {
    super(problem?.detail ?? problem?.title ?? fallback ?? `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.code = problem?.code ?? (status === 0 ? "network_error" : "http_error");
    this.problem = problem;
  }

  /** Per-field validation messages from a 422, keyed by the last `loc` segment. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const err of this.problem?.errors ?? []) {
      const { loc, msg } = err as { loc?: unknown; msg?: unknown };
      if (Array.isArray(loc) && typeof msg === "string") {
        const field: unknown = loc.at(-1);
        if (typeof field === "string" && !(field in out)) out[field] = msg;
      }
    }
    return out;
  }
}

export function isProblem(value: unknown): value is Problem {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { status?: unknown }).status === "number" &&
    typeof (value as { title?: unknown }).title === "string"
  );
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}
