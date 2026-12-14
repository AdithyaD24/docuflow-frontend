import { initials } from "@/app/UserMenu";
import { Tooltip } from "@/components/ui/tooltip";
import { useAuth } from "@/features/auth/store";

import { useViewer } from "../viewer/store";
import { colorFor, peopleIn, usePresence, type Peer } from "./presence";

const NO_PEERS: Record<string, Peer> = {};
const MAX_SHOWN = 4;

/** You plus everyone else in the document; click someone to jump to their page. */
export function PresenceAvatars({ documentId }: { documentId: string }) {
  const user = useAuth((s) => s.user);
  const room = usePresence((s) => s.rooms[documentId] ?? NO_PEERS);
  const goToPage = useViewer((s) => s.goToPage);
  const others = peopleIn(room).filter((p) => p.user.id !== user?.id);
  const shown = others.slice(0, MAX_SHOWN);
  const hidden = others.length - shown.length;
  const label =
    others.length === 0
      ? "Only you are viewing this document"
      : `${String(others.length + 1)} people viewing this document`;

  return (
    <div className="flex -space-x-2" role="group" aria-label={label}>
      {shown.map((p) => (
        <Tooltip
          key={p.user.id}
          content={p.page !== null ? `${p.user.name} · page ${String(p.page + 1)}` : p.user.name}
        >
          <button
            type="button"
            aria-label={
              p.page !== null
                ? `${p.user.name}, on page ${String(p.page + 1)}. Go to their page`
                : p.user.name
            }
            className="ring-background flex size-7 items-center justify-center rounded-full text-[11px] font-semibold text-white ring-2"
            style={{ backgroundColor: colorFor(p.user.id) }}
            onClick={() => p.page !== null && goToPage(p.page)}
          >
            {initials(p.user.name)}
          </button>
        </Tooltip>
      ))}
      {hidden > 0 ? (
        <span className="bg-muted text-muted-foreground ring-background flex size-7 items-center justify-center rounded-full text-[11px] font-semibold ring-2">
          +{hidden}
        </span>
      ) : null}
      {user ? (
        <Tooltip content={`${user.name} (you)`}>
          <span className="bg-primary text-primary-foreground ring-background flex size-7 items-center justify-center rounded-full text-[11px] font-semibold ring-2">
            {initials(user.name)}
          </span>
        </Tooltip>
      ) : null}
    </div>
  );
}
