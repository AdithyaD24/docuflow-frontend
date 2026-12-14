import { useEffect, useState, type ReactNode } from "react";

import { useAuth } from "@/features/auth/store";

import { createRealtimeClient, RealtimeContext } from "./client";

/** One socket per signed-in tab, for every page under the auth guard. */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const userId = useAuth((s) => s.user?.id ?? null);
  const [client] = useState(createRealtimeClient);

  useEffect(() => {
    if (!userId) return;
    client.start();
    const online = () => client.nudge();
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      client.stop();
    };
  }, [client, userId]);

  return <RealtimeContext value={client}>{children}</RealtimeContext>;
}
