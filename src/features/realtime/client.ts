import { createContext } from "react";

import { api, unwrap } from "@/lib/api";
import { RealtimeClient, websocketUrl } from "@/lib/realtime";

export function createRealtimeClient(): RealtimeClient {
  return new RealtimeClient({
    getTicket: async () => (await unwrap(api.POST("/api/v1/realtime/ticket"))).ticket,
    url: (ticket) => websocketUrl(ticket),
  });
}

export const RealtimeContext = createContext<RealtimeClient | null>(null);
