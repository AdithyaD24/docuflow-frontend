/** Notification inbox (backend D-050): `GET /notifications`, `POST /notifications/read`. */
import { useQuery, type QueryClient } from "@tanstack/react-query";

import { api, unwrap } from "@/lib/api";
import type { components } from "@/types/api";

export type Notification = components["schemas"]["NotificationOut"];
export type NotificationPage = components["schemas"]["NotificationPage"];

export const notificationKeys = { inbox: ["notifications"] as const };
const PAGE = 20;

export function useInbox() {
  return useQuery({
    queryKey: notificationKeys.inbox,
    queryFn: () => unwrap(api.GET("/api/v1/notifications", { params: { query: { limit: PAGE } } })),
    // Live updates come over the socket; this is the fallback when it's down.
    refetchInterval: 120_000,
  });
}

export async function markRead(qc: QueryClient, ids: string[] | "all"): Promise<void> {
  const now = new Date().toISOString();
  qc.setQueryData<NotificationPage>(notificationKeys.inbox, (page) => {
    if (!page) return page;
    const items = page.items.map((n) =>
      (ids === "all" || ids.includes(n.id)) && !n.read_at ? { ...n, read_at: now } : n,
    );
    const cleared = page.items.filter(
      (n) => !n.read_at && (ids === "all" || ids.includes(n.id)),
    ).length;
    return {
      ...page,
      items,
      unread_count: ids === "all" ? 0 : Math.max(0, page.unread_count - cleared),
    };
  });
  try {
    const res = await unwrap(
      api.POST("/api/v1/notifications/read", {
        body: ids === "all" ? { all: true } : { ids, all: false },
      }),
    );
    qc.setQueryData<NotificationPage>(notificationKeys.inbox, (page) =>
      page ? { ...page, unread_count: res.unread_count } : page,
    );
  } catch {
    await qc.invalidateQueries({ queryKey: notificationKeys.inbox });
  }
}

/** Put a pushed notification at the top of the cached inbox. */
export function prependNotification(qc: QueryClient, note: Notification): void {
  qc.setQueryData<NotificationPage>(notificationKeys.inbox, (page) => {
    if (!page) return page;
    if (page.items.some((n) => n.id === note.id)) return page;
    return {
      ...page,
      items: [note, ...page.items].slice(0, PAGE),
      unread_count: page.unread_count + (note.read_at ? 0 : 1),
    };
  });
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" && v.length > 0 ? v : fallback;
}

export interface Described {
  title: string;
  detail: string | null;
  href: string | null;
}

/** Human text and destination for each notification type. Unknown types still render. */
export function describe(n: Pick<Notification, "type" | "payload">): Described {
  const p = n.payload;
  const actor = str((p.actor as { name?: unknown } | undefined)?.name, "Someone");
  const doc = str(p.document_id);
  switch (n.type) {
    case "comment.mention":
      return {
        title: `${actor} mentioned you in ${str(p.document_name, "a document")}`,
        detail: str(p.excerpt) || null,
        href: doc
          ? `/d/${encodeURIComponent(doc)}?thread=${encodeURIComponent(str(p.thread_id))}`
          : null,
      };
    case "workspace.member_added":
      return {
        title: `${actor} added you to ${str(p.workspace_name, "a workspace")}`,
        detail: p.role ? `Role: ${str(p.role)}` : null,
        href: `/?workspace=${encodeURIComponent(str(p.workspace_id))}`,
      };
    case "document.failed":
      return {
        title: `${str(p.name, "A document")} couldn't be processed`,
        detail: null,
        href: null,
      };
    case "document.quarantined":
      return {
        title: `${str(p.name, "A document")} was blocked by the malware scan`,
        detail: null,
        href: null,
      };
    default:
      return { title: n.type.replace(/[._]/g, " "), detail: null, href: doc ? `/d/${doc}` : null };
  }
}
