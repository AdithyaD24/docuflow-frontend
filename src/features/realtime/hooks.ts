import { useContext, useEffect, useRef, useSyncExternalStore } from "react";

import type { ConnectionState, RealtimeClient, ServerMessage } from "@/lib/realtime";

import { RealtimeContext } from "./client";

export function useRealtime(): RealtimeClient | null {
  return useContext(RealtimeContext);
}

export function useConnectionState(): ConnectionState {
  const client = useRealtime();
  return useSyncExternalStore(
    (cb) => client?.onState(cb) ?? (() => undefined),
    () => client?.state ?? "idle",
  );
}

/** Subscribe to message types for the component's lifetime; the handler may change freely. */
export function useRealtimeEvent(types: readonly string[], handler: (msg: ServerMessage) => void) {
  const client = useRealtime();
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  const key = types.join(",");
  useEffect(() => {
    if (!client) return;
    const offs = key.split(",").map((t) => client.on(t, (m) => ref.current(m)));
    return () => {
      for (const off of offs) off();
    };
  }, [client, key]);
}
