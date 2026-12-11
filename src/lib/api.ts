/**
 * Typed API client. Types come from the backend's OpenAPI (`npm run api:pull`).
 *
 * Auth model (backend spec §11): the access token lives in memory; the refresh token is an
 * httpOnly cookie scoped to /api/v1/auth; refresh/logout need the double-submit CSRF header.
 * On a 401 the client refreshes once (single flight) and retries the request.
 */
import createClient from "openapi-fetch";

import { useAuth, type User } from "@/features/auth/store";
import { readCookie } from "@/lib/cookies";
import { ApiError, isProblem } from "@/lib/problem";
import type { paths } from "@/types/api";

export const API_ORIGIN = import.meta.env.VITE_API_ORIGIN ?? "";
export const CSRF_COOKIE = "docuflow_csrf";
export const CSRF_HEADER = "X-CSRF-Token";

const NO_RETRY_PATHS = ["/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/logout"];

let refreshing: Promise<boolean> | null = null;

interface TokenBody {
  access_token: string;
  user: User;
}

function csrfHeaders(): Record<string, string> {
  const token = readCookie(CSRF_COOKIE);
  return token ? { [CSRF_HEADER]: token } : {};
}

/** Exchange the refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      if (!readCookie(CSRF_COOKIE)) {
        useAuth.getState().clear();
        return false;
      }
      const res = await fetch(`${API_ORIGIN}/api/v1/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: csrfHeaders(),
      });
      if (!res.ok) {
        useAuth.getState().clear();
        return false;
      }
      const body = (await res.json()) as TokenBody;
      useAuth.getState().setSession(body.access_token, body.user);
      return true;
    } catch {
      useAuth.getState().clear();
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

function authorize(request: Request): Request {
  const token = useAuth.getState().accessToken;
  if (token) request.headers.set("Authorization", `Bearer ${token}`);
  const path = new URL(request.url, window.location.origin).pathname;
  if (path === "/api/v1/auth/logout" || path === "/api/v1/auth/refresh") {
    for (const [k, v] of Object.entries(csrfHeaders())) request.headers.set(k, v);
  }
  return request;
}

export async function authFetch(input: Request): Promise<Response> {
  const retry = input.clone();
  const hadToken = useAuth.getState().accessToken !== null;
  let response: Response;
  try {
    response = await fetch(authorize(input));
  } catch (err) {
    throw new ApiError(0, null, err instanceof Error ? err.message : "Network error");
  }
  const path = new URL(input.url, window.location.origin).pathname;
  if (response.status === 401 && hadToken && !NO_RETRY_PATHS.includes(path)) {
    if (await refreshSession()) response = await fetch(authorize(retry));
  }
  return response;
}

export const api = createClient<paths>({
  // Absolute, so Request objects are valid everywhere (Node's fetch rejects relative URLs).
  baseUrl: API_ORIGIN || window.location.origin,
  credentials: "include",
  fetch: authFetch,
});

interface ApiResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** Resolve an openapi-fetch call to its data, or throw an {@link ApiError}. */
export async function unwrap<T>(call: Promise<ApiResult<T>>): Promise<T> {
  const { data, error, response } = await call;
  if (!response.ok) {
    throw new ApiError(response.status, isProblem(error) ? error : null, response.statusText);
  }
  return data as T;
}
