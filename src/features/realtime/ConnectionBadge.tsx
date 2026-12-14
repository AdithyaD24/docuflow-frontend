import { WifiOff } from "lucide-react";

import { useConnectionState } from "./hooks";

/** Shown only while live updates are interrupted; edits still save through the API. */
export function ConnectionBadge() {
  const state = useConnectionState();
  if (state !== "reconnecting") return null;
  return (
    <span
      role="status"
      className="text-foreground flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs"
    >
      <WifiOff className="size-3.5" aria-hidden />
      Reconnecting…
    </span>
  );
}
