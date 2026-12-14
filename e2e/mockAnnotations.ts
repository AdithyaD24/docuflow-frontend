/**
 * In-memory annotation + comment API with the backend's contract (rev/If-Match, soft delete,
 * restore, threads, mentionable). State lives in the closure, so it survives page reloads.
 */
import type { Page, Route } from "@playwright/test";

import { DOC_ID, user } from "./mockApi";
import type { MockHub } from "./mockRealtime";

type Json = Record<string, unknown>;

export const BO = {
  id: "0190c0de-0000-7000-8000-0000000000bb",
  name: "Bo Builder",
  email: "bo@example.com",
};

export interface AnnotationLog {
  annotations: Map<string, Json>;
  requests: { method: string; path: string; body: Json | null; at: number }[];
  threads: Json[];
}

export function newLog(): AnnotationLog {
  return { annotations: new Map(), requests: [], threads: [] };
}

/**
 * `log` and `hub` may be shared by several pages: they then act like one server with several
 * people on it (writes by one are broadcast to the others, as the API does after a commit).
 */
export async function mockAnnotations(
  page: Page,
  {
    log = newLog(),
    hub,
    me = { id: user.id, name: user.name },
  }: { log?: AnnotationLog; hub?: MockHub; me?: { id: string; name: string } } = {},
): Promise<AnnotationLog> {
  const emit = (type: string, data: Json) => hub?.broadcast(DOC_ID, type, data);
  const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
      headers,
    });
  const now = () => new Date().toISOString();
  const author = me;
  const record = (route: Route): Json | null => {
    const req = route.request();
    const body = req.postData() ? (JSON.parse(req.postData() ?? "{}") as Json) : null;
    log.requests.push({
      method: req.method(),
      path: new URL(req.url()).pathname,
      body,
      at: Date.now(),
    });
    return body;
  };
  const live = () => [...log.annotations.values()].filter((a) => a.deleted_at === null);

  await page.route(`**/api/v1/documents/${DOC_ID}/annotations`, async (route) => {
    const body = record(route);
    if (route.request().method() === "GET") {
      // `?since=` returns everything changed after it, tombstones included (backend D-043).
      const since = new URL(route.request().url()).searchParams.get("since");
      const items = since
        ? [...log.annotations.values()].filter((a) => String(a.updated_at) > since)
        : live();
      return json(route, { items, synced_at: now() });
    }
    const id = typeof body?.id === "string" ? body.id : crypto.randomUUID();
    const a = {
      id,
      document_id: DOC_ID,
      version_id: user.id,
      page_index: body?.page_index,
      type: body?.type,
      geometry: body?.geometry,
      style: body?.style ?? null,
      content: body?.content ?? null,
      rev: 1,
      author,
      created_at: now(),
      updated_at: now(),
      deleted_at: null,
    };
    log.annotations.set(id, a);
    emit("annotation.created", a);
    return json(route, a, 201, { ETag: '"1"' });
  });

  await page.route("**/api/v1/annotations/*", async (route) => {
    const body = record(route);
    const id = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    const a = log.annotations.get(id);
    if (!a || a.deleted_at !== null) return json(route, { code: "annotation_not_found" }, 404);
    if (route.request().method() === "DELETE") {
      const rev = Number(a.rev) + 1;
      log.annotations.set(id, { ...a, deleted_at: now(), updated_at: now(), rev });
      emit("annotation.deleted", { id, document_id: DOC_ID, page_index: a.page_index, rev });
      return route.fulfill({ status: 204 });
    }
    if (route.request().headers()["if-match"] !== `"${String(a.rev)}"`) {
      return json(route, { code: "etag_mismatch", status: 412, title: "Precondition Failed" }, 412);
    }
    const next = { ...a, ...body, rev: Number(a.rev) + 1, updated_at: now() };
    log.annotations.set(id, next);
    emit("annotation.updated", next);
    return json(route, next);
  });

  await page.route("**/api/v1/annotations/*/restore", async (route) => {
    record(route);
    const id = new URL(route.request().url()).pathname.split("/").at(-2) ?? "";
    const a = log.annotations.get(id);
    if (!a) return json(route, { code: "annotation_not_found" }, 404);
    const next = { ...a, deleted_at: null, rev: Number(a.rev) + 1, updated_at: now() };
    log.annotations.set(id, next);
    emit("annotation.created", next);
    return json(route, next);
  });

  await page.route(`**/api/v1/documents/${DOC_ID}/threads**`, async (route) => {
    const body = record(route);
    if (route.request().method() === "GET") return json(route, log.threads);
    const text = typeof body?.body === "string" ? body.body : "";
    const thread = {
      id: crypto.randomUUID(),
      document_id: DOC_ID,
      annotation_id: body?.annotation_id ?? null,
      page_index: body?.page_index ?? 0,
      resolved_at: null,
      resolved_by: null,
      created_at: now(),
      comments: [
        {
          id: crypto.randomUUID(),
          thread_id: "",
          author,
          body: text,
          mentions: text.includes(BO.id) ? [BO.id] : [],
          created_at: now(),
          edited_at: null,
          deleted: false,
        },
      ],
    };
    log.threads.push(thread);
    emit("thread.created", thread);
    return json(route, thread, 201);
  });

  await page.route("**/api/v1/threads/*/*", async (route) => {
    record(route);
    const [, , , , id, action] = new URL(route.request().url()).pathname.split("/");
    const t = log.threads.find((x) => x.id === id);
    if (!t) return json(route, { code: "thread_not_found" }, 404);
    if (action === "resolve") Object.assign(t, { resolved_at: now(), resolved_by: user.id });
    if (action === "reopen") Object.assign(t, { resolved_at: null, resolved_by: null });
    return json(route, t);
  });

  await page.route(`**/api/v1/documents/${DOC_ID}/mentionable**`, async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q")?.toLowerCase() ?? "";
    return json(
      route,
      [BO, { id: user.id, name: user.name, email: user.email }].filter((p) =>
        p.name.toLowerCase().includes(q),
      ),
    );
  });

  return log;
}
