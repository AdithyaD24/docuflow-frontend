/**
 * Sharing (backend Phase 7): access list, invitations, share links, guest sessions, activity.
 * Guest share tokens live in memory only (component state), never in storage or the URL.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap } from "@/lib/api";
import type { components } from "@/types/api";

type S = components["schemas"];
export type Access = S["AccessOut"];
export type Permission = S["PermissionOut"];
export type ShareLink = S["ShareLinkOut"];
export type ShareLinkCreated = S["ShareLinkCreated"];
export type LinkInfo = S["LinkInfoOut"];
export type LinkOpened = S["LinkOpenedOut"];
export type Activity = S["ActivityOut"];
export type GrantRole = S["InviteCreate"]["role"];

export type LinkRole = S["ShareLinkCreate"]["role"];

export const GRANT_ROLES: GrantRole[] = ["viewer", "commenter", "editor"];
/** Anyone holding a link can use it, so the API never lets a link grant editing. */
export const LINK_ROLES: LinkRole[] = ["viewer", "commenter"];

export const sharingKeys = {
  access: (documentId: string) => ["access", documentId] as const,
  activity: (documentId: string) => ["activity", documentId] as const,
};

/** The URL a recipient opens. The token rides in the fragment, which browsers never send. */
export function shareUrl(token: string, origin = window.location.origin): string {
  return `${origin}/s#${token}`;
}

/** Reads the token back out of `location.hash` (tolerates a leading `#` or `#t=`). */
export function tokenFromHash(hash: string): string | null {
  const raw = hash.replace(/^#/, "").replace(/^t=/, "").trim();
  return raw.length >= 16 ? decodeURIComponent(raw) : null;
}

/** Active links first; revoked and expired ones are history. */
export function linkState(link: ShareLink, now = Date.now()): "active" | "revoked" | "expired" {
  if (link.revoked_at) return "revoked";
  if (link.expires_at && Date.parse(link.expires_at) <= now) return "expired";
  return "active";
}

/** `YYYY-MM-DD` from a date input → end of that day, local time, as ISO; "" → null. */
export function expiryFromDate(value: string): string | null {
  if (!value) return null;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 23, 59, 59).toISOString();
}

const docPath = (documentId: string) => ({ path: { document_id: documentId } });

export function useAccess(documentId: string, enabled = true) {
  return useQuery({
    queryKey: sharingKeys.access(documentId),
    enabled,
    queryFn: () =>
      unwrap(api.GET("/api/v1/documents/{document_id}/access", { params: docPath(documentId) })),
  });
}

export function useSharingMutations(documentId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: sharingKeys.access(documentId) });
  return {
    invite: useMutation({
      mutationFn: (body: { email: string; role: GrantRole }) =>
        unwrap(
          api.POST("/api/v1/documents/{document_id}/permissions", {
            params: docPath(documentId),
            body,
          }),
        ),
      onSuccess: refresh,
    }),
    changeRole: useMutation({
      mutationFn: ({ id, role }: { id: string; role: GrantRole }) =>
        unwrap(
          api.PATCH("/api/v1/documents/{document_id}/permissions/{permission_id}", {
            params: { path: { document_id: documentId, permission_id: id } },
            body: { role },
          }),
        ),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) =>
        unwrap(
          api.DELETE("/api/v1/documents/{document_id}/permissions/{permission_id}", {
            params: { path: { document_id: documentId, permission_id: id } },
          }),
        ),
      onSuccess: refresh,
    }),
    createLink: useMutation({
      mutationFn: (body: { role: LinkRole; password: string | null; expires_at: string | null }) =>
        unwrap(
          api.POST("/api/v1/documents/{document_id}/share-links", {
            params: docPath(documentId),
            body,
          }),
        ),
      onSuccess: refresh,
    }),
    revokeLink: useMutation({
      mutationFn: (id: string) =>
        unwrap(
          api.DELETE("/api/v1/documents/{document_id}/share-links/{link_id}", {
            params: { path: { document_id: documentId, link_id: id } },
          }),
        ),
      onSuccess: refresh,
    }),
  };
}

export function useDocumentActivity(documentId: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: sharingKeys.activity(documentId),
    enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/v1/documents/{document_id}/activity", {
          params: {
            path: { document_id: documentId },
            query: pageParam ? { cursor: pageParam, limit: 30 } : { limit: 30 },
          },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? null,
  });
}

export const linkApi = {
  info: (token: string) => unwrap(api.POST("/api/v1/share/info", { body: { token } })),
  open: (token: string, password: string | null) =>
    unwrap(api.POST("/api/v1/share/open", { body: password ? { token, password } : { token } })),
};

const guestHeader = (shareToken: string) => ({ header: { "X-Share-Token": shareToken } });

/** Read-only calls for a guest holding a share token. */
export const guestApi = {
  document: (shareToken: string) =>
    unwrap(api.GET("/api/v1/share/session/document", { params: guestHeader(shareToken) })),
  view: (shareToken: string, signal?: AbortSignal) =>
    unwrap(
      api.GET("/api/v1/share/session/view", {
        params: guestHeader(shareToken),
        ...(signal ? { signal } : {}),
      }),
    ),
  annotations: (shareToken: string) =>
    unwrap(api.GET("/api/v1/share/session/annotations", { params: guestHeader(shareToken) })),
};

const JOB_TEXT: Record<string, string> = {
  organize: "reorganized pages",
  rotate: "rotated pages",
  reorder: "reordered pages",
  delete_pages: "deleted pages",
  insert: "inserted pages",
  compress: "compressed it",
  restore_version: "restored an earlier version",
  redact: "applied permanent redactions",
};

/** Human text for an audit action (backend names), e.g. `document.shared` → "shared it as editor". */
export function describeActivity(a: Activity): string {
  const meta = a.metadata as Record<string, unknown>;
  const str = (k: string) => (typeof meta[k] === "string" ? meta[k] : null);
  const role = str("role");
  const as = role ? ` as ${role}` : "";
  switch (a.action) {
    case "document.uploaded":
    case "document.created":
      return "uploaded the document";
    case "document.updated":
      return str("name") ? `renamed it to “${str("name") ?? ""}”` : "updated the details";
    case "document.downloaded":
      return "downloaded it";
    case "document.exported":
      return meta.flatten === true ? "downloaded a flattened copy" : "exported a copy";
    case "document.version_created": {
      const job = str("job_type");
      const what = (job && JOB_TEXT[job]) ?? "saved a new version";
      return typeof meta.version === "number" ? `${what} (version ${String(meta.version)})` : what;
    }
    case "document.history_purged":
      return "deleted earlier versions";
    case "document.trashed":
      return "moved it to trash";
    case "document.restored":
      return "restored it from trash";
    case "document.shared":
      return `gave someone access${as}`;
    case "document.invited":
      return `invited ${str("email") ?? "someone"}${as}`;
    case "document.permission_changed":
      return `changed someone's access from ${str("from") ?? "?"} to ${str("to") ?? "?"}`;
    case "document.unshared":
      return "removed someone's access";
    case "document.left":
      return "left the document";
    case "share_link.created":
      return `created a ${role ? `${role} ` : ""}share link`;
    case "share_link.revoked":
      return "revoked a share link";
    case "share_link.opened":
      return `opened a share link${as}`;
    case "share_link.password_failed":
      return "entered a wrong share-link password";
    case "annotations.imported":
      return "imported annotations";
    case "annotations.exported":
      return "exported annotations";
    default:
      return a.action.replace(/[._]/g, " ");
  }
}
