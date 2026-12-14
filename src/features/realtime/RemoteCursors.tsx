import { useMemo } from "react";

import { pdfToViewportPoint, type ViewportGeometry } from "@/lib/pdfCoords";

import { colorFor, usePresence, type Peer } from "./presence";

const NO_PEERS: Record<string, Peer> = {};

/** Other people's pointers on one page. Positions are PDF points, so they land on the same
 * spot of the page whatever each person's zoom or rotation. */
export function RemoteCursors({
  documentId,
  pageIndex,
  vp,
}: {
  documentId: string;
  pageIndex: number;
  vp: ViewportGeometry;
}) {
  const room = usePresence((s) => s.rooms[documentId] ?? NO_PEERS);
  const here = useMemo(
    () => Object.values(room).filter((p) => p.page === pageIndex && p.cursor !== null),
    [room, pageIndex],
  );
  if (!here.length) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-[6] overflow-hidden" aria-hidden>
      {here.map((p) => {
        if (!p.cursor) return null;
        const [x, y] = pdfToViewportPoint([p.cursor.x, p.cursor.y], vp);
        const color = colorFor(p.user.id);
        return (
          <div
            key={p.connectionId}
            data-testid="remote-cursor"
            className="absolute top-0 left-0 transition-transform duration-75 ease-linear"
            style={{ transform: `translate(${x}px, ${y}px)` }}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" className="drop-shadow">
              <path d="M1 1l5.5 13 2-5.5L14 6.5z" fill={color} stroke="white" strokeWidth="1" />
            </svg>
            <span
              className="ml-3 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-white"
              style={{ backgroundColor: color }}
            >
              {p.user.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
