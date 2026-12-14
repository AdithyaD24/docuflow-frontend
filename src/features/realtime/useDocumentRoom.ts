/**
 * Joins a document's realtime room for as long as the viewer is open and keeps its caches
 * live: annotations (merged by rev), threads, the document itself, and presence.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { ServerMessage } from "@/lib/realtime";

import { annotationKeys } from "../annotations/api";
import { keys as documentKeys } from "../documents/queries";
import { isOwnJob, versionKeys } from "../pageops/api";
import { useViewer } from "../viewer/store";
import { useRealtime } from "./hooks";
import { toPeer, usePresence, type Peer } from "./presence";
import { applyAnnotationEvent, resyncAnnotations } from "./sync";

export interface RoomState {
  /** A page operation created a new version (Phase 6); offer a reload instead of yanking it. */
  newerVersion: boolean;
  /** Access was revoked while the document was open. */
  accessLost: boolean;
}

export interface Room extends RoomState {
  /** Load the newer version now. */
  reload: () => void;
}

const ANNOTATION_EVENTS = [
  "annotation.created",
  "annotation.updated",
  "annotation.deleted",
  "annotations.imported",
];
const THREAD_EVENTS = [
  "thread.created",
  "thread.resolved",
  "thread.reopened",
  "comment.created",
  "comment.updated",
  "comment.deleted",
];
const DOCUMENT_EVENTS = ["document.ready", "job.completed", "job.failed", "job.progress"];

function forDocument(msg: ServerMessage, documentId: string): boolean {
  const id = msg.data.document_id;
  return id === undefined || id === null || id === documentId;
}

export function useDocumentRoom(documentId: string | undefined, enabled: boolean): Room {
  const client = useRealtime();
  const qc = useQueryClient();
  const [state, setState] = useState<RoomState>({ newerVersion: false, accessLost: false });

  useEffect(() => {
    if (!client || !documentId || !enabled) return;
    const presence = usePresence.getState();
    const own = (p: Peer | null): p is Peer => p !== null && p.connectionId !== client.connectionId;
    const refreshThreads = () =>
      void qc.invalidateQueries({ queryKey: annotationKeys.threads(documentId) });
    const resync = () => {
      void resyncAnnotations(qc, documentId);
      refreshThreads();
      void qc.invalidateQueries({ queryKey: documentKeys.document(documentId) });
    };

    const offs = [
      client.on("joined", (m) => {
        if (m.data.document_id !== documentId) return;
        const peers = (Array.isArray(m.data.presence) ? m.data.presence : []).map(toPeer);
        presence.reset(documentId, peers.filter(own));
        setState((s) => (s.accessLost ? { ...s, accessLost: false } : s));
        resync(); // covers whatever happened between page load (or the drop) and the join
      }),
      client.on("left", (m) => {
        if (m.data.document_id !== documentId) return;
        presence.clear(documentId);
        if (m.data.reason === "forbidden") setState((s) => ({ ...s, accessLost: true }));
      }),
      ...["presence.join", "presence.update"].map((t) =>
        client.on(t, (m) => {
          if (!forDocument(m, documentId)) return;
          const peer = toPeer(m.data);
          if (own(peer)) presence.upsert(documentId, peer);
        }),
      ),
      client.on("presence.leave", (m) => {
        if (forDocument(m, documentId) && typeof m.data.connection_id === "string") {
          presence.remove(documentId, m.data.connection_id);
        }
      }),
      ...ANNOTATION_EVENTS.map((t) =>
        client.on(t, (m) => {
          if (forDocument(m, documentId)) applyAnnotationEvent(qc, documentId, t, m.data);
        }),
      ),
      ...THREAD_EVENTS.map((t) => client.on(t, refreshThreads)),
      ...DOCUMENT_EVENTS.map((t) =>
        client.on(t, (m) => {
          if (m.data.document_id === documentId) {
            void qc.invalidateQueries({ queryKey: documentKeys.document(documentId) });
          }
        }),
      ),
      client.on("document.version_created", (m) => {
        if (m.data.document_id !== documentId) return;
        void qc.invalidateQueries({ queryKey: versionKeys.list(documentId) });
        if (isOwnJob(m.data.job_id)) {
          // Our own change: load it right away (F-028).
          void qc.invalidateQueries({ queryKey: documentKeys.document(documentId) });
          void qc.invalidateQueries({ queryKey: annotationKeys.list(documentId) });
        } else {
          setState((s) => ({ ...s, newerVersion: true }));
        }
      }),
      // After a drop the room is rejoined automatically (`joined` resyncs); a `resync` from
      // the gateway means events were lost while the socket stayed up.
      client.on("resync", resync),
    ];
    const leave = client.join(documentId);

    // Tell the room which page we're on (cursor moves are reported by the pages).
    const report = (page: number) => client.updatePresence(documentId, page, null);
    report(useViewer.getState().currentPage);
    const offPage = useViewer.subscribe((s, prev) => {
      if (s.currentPage !== prev.currentPage) report(s.currentPage);
    });
    cursorSink = (page, cursor) => client.updatePresence(documentId, page, cursor);

    return () => {
      for (const off of offs) off();
      offPage();
      cursorSink = null;
      leave();
      presence.clear(documentId);
    };
  }, [client, qc, documentId, enabled]);

  return {
    ...state,
    reload: () => {
      setState((s) => ({ ...s, newerVersion: false }));
      if (!documentId) return;
      void qc.invalidateQueries({ queryKey: documentKeys.document(documentId) });
      void qc.invalidateQueries({ queryKey: annotationKeys.list(documentId) });
    },
  };
}

let cursorSink: ((page: number, cursor: { x: number; y: number } | null) => void) | null = null;

/** Called by a page as the pointer moves over it (PDF points), or with null when it leaves. */
export function reportCursor(page: number, cursor: { x: number; y: number } | null): void {
  cursorSink?.(page, cursor);
}
