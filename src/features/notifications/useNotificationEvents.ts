import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { useRealtimeEvent } from "../realtime/hooks";
import {
  describe,
  markRead,
  notificationKeys,
  prependNotification,
  type Notification,
} from "./api";

function isNotification(
  data: Record<string, unknown>,
): data is Notification & Record<string, unknown> {
  return (
    typeof data.id === "string" && typeof data.type === "string" && typeof data.payload === "object"
  );
}

/** Live notifications: update the bell's cache and show a toast with a shortcut. */
export function useNotificationEvents() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  useRealtimeEvent(["notification.new"], (msg) => {
    if (!isNotification(msg.data)) {
      void qc.invalidateQueries({ queryKey: notificationKeys.inbox });
      return;
    }
    const note = msg.data;
    prependNotification(qc, note);
    const d = describe(note);
    toast(d.title, {
      description: d.detail ?? undefined,
      action: d.href
        ? {
            label: "Open",
            onClick: () => {
              void markRead(qc, [note.id]);
              void navigate(d.href ?? "/");
            },
          }
        : undefined,
    });
  });
  // Missed pushes while disconnected: the inbox catches up on reconnect.
  useRealtimeEvent(["reconnected", "resync"], () => {
    void qc.invalidateQueries({ queryKey: notificationKeys.inbox });
  });
}
