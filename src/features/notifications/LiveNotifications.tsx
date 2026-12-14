import { useNotificationEvents } from "./useNotificationEvents";

/** Mounted once under the auth guard: toasts and bell updates on every page. */
export function LiveNotifications() {
  useNotificationEvents();
  return null;
}
