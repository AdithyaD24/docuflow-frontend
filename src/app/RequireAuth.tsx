import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";

import { Spinner } from "@/components/ui/feedback";
import { bootstrapSession } from "@/features/auth/session";
import { useAuth } from "@/features/auth/store";
import { LiveNotifications } from "@/features/notifications/LiveNotifications";
import { RealtimeProvider } from "@/features/realtime/RealtimeProvider";

/** Protected routes (spec Phase 1): restore the session from the refresh cookie, else sign in. */
export function RequireAuth() {
  const status = useAuth((s) => s.status);
  const location = useLocation();

  useEffect(() => {
    void bootstrapSession();
  }, []);

  if (status === "unknown") {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Restoring your session" />
      </div>
    );
  }
  if (status === "anonymous") {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return (
    <RealtimeProvider>
      <LiveNotifications />
      <Outlet />
    </RealtimeProvider>
  );
}

/** Public auth pages: resolve the session first so signed-in users are sent on. */
export function PublicOnly() {
  const status = useAuth((s) => s.status);
  useEffect(() => {
    void bootstrapSession();
  }, []);
  if (status === "unknown") {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }
  return <Outlet />;
}
