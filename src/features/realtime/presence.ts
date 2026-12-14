/**
 * Who else is in a document right now (backend D-048): one entry per connection, so two tabs
 * of the same person are two cursors but one avatar. Our own connection is never stored.
 */
import { create } from "zustand";

import type { Cursor } from "@/lib/realtime";

export interface Peer {
  connectionId: string;
  user: { id: string; name: string };
  page: number | null;
  cursor: Cursor | null;
}

interface PresenceState {
  /** documentId → connectionId → peer */
  rooms: Record<string, Record<string, Peer>>;
  reset: (documentId: string, peers: Peer[]) => void;
  upsert: (documentId: string, peer: Peer) => void;
  remove: (documentId: string, connectionId: string) => void;
  clear: (documentId: string) => void;
}

export const usePresence = create<PresenceState>()((set) => ({
  rooms: {},
  reset: (documentId, peers) =>
    set((s) => ({
      rooms: {
        ...s.rooms,
        [documentId]: Object.fromEntries(peers.map((p) => [p.connectionId, p])),
      },
    })),
  upsert: (documentId, peer) =>
    set((s) => ({
      rooms: {
        ...s.rooms,
        [documentId]: { ...(s.rooms[documentId] ?? {}), [peer.connectionId]: peer },
      },
    })),
  remove: (documentId, connectionId) =>
    set((s) => {
      const room = s.rooms[documentId];
      if (!room || !(connectionId in room)) return s;
      const rest = Object.fromEntries(Object.entries(room).filter(([id]) => id !== connectionId));
      return { rooms: { ...s.rooms, [documentId]: rest } };
    }),
  clear: (documentId) =>
    set((s) =>
      documentId in s.rooms
        ? { rooms: Object.fromEntries(Object.entries(s.rooms).filter(([id]) => id !== documentId)) }
        : s,
    ),
}));

/** Parse a presence entry from the wire; null when malformed. */
export function toPeer(data: unknown): Peer | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  const user = d.user as Record<string, unknown> | undefined;
  if (typeof d.connection_id !== "string" || typeof user?.id !== "string") return null;
  const c = d.cursor as Record<string, unknown> | null | undefined;
  const cursor =
    c && typeof c.x === "number" && typeof c.y === "number" ? { x: c.x, y: c.y } : null;
  return {
    connectionId: d.connection_id,
    user: { id: user.id, name: typeof user.name === "string" ? user.name : "Someone" },
    page: typeof d.page === "number" ? d.page : null,
    cursor,
  };
}

/** One entry per person (several tabs collapse), in a stable order. */
export function peopleIn(room: Record<string, Peer> | undefined): Peer[] {
  const byUser = new Map<string, Peer>();
  for (const p of Object.values(room ?? {})) {
    const seen = byUser.get(p.user.id);
    if (!seen || (seen.page === null && p.page !== null)) byUser.set(p.user.id, p);
  }
  return [...byUser.values()].sort((a, b) => a.user.name.localeCompare(b.user.name));
}

const COLORS = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#9333ea", "#0891b2", "#c026d3"];

/** A stable color per person, the same in every browser. */
export function colorFor(userId: string): string {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length] ?? "#2563eb";
}
