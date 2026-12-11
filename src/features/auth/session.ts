import { api, refreshSession, unwrap } from "@/lib/api";

import { useAuth } from "./store";

export async function login(email: string, password: string): Promise<void> {
  const body = await unwrap(api.POST("/api/v1/auth/login", { body: { email, password } }));
  useAuth.getState().setSession(body.access_token, body.user);
}

export async function logout(): Promise<void> {
  try {
    await api.POST("/api/v1/auth/logout");
  } finally {
    useAuth.getState().clear();
  }
}

/** On app start: restore the session from the refresh cookie, if any. */
export async function bootstrapSession(): Promise<void> {
  if (useAuth.getState().status !== "unknown") return;
  await refreshSession();
}
