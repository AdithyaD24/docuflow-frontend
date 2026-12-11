import { useAuth } from "@/features/auth/store";

import { api, authFetch, refreshSession, unwrap } from "./api";
import { ApiError } from "./problem";

const user = {
  id: "u1",
  email: "ada@example.com",
  name: "Ada Lovelace",
  email_verified: true,
  created_at: "2026-01-01T00:00:00Z",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" },
  });
}

const problem = (status: number, code: string) => ({
  type: "about:blank",
  title: code,
  status,
  code,
  detail: `${code} detail`,
});

describe("api client", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    document.cookie = "docuflow_csrf=csrf-1; path=/";
    useAuth.setState({ status: "authenticated", accessToken: "old", user });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.cookie = "docuflow_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  });

  it("sends the bearer token", async () => {
    fetchMock.mockResolvedValueOnce(json(user));
    await unwrap(api.GET("/api/v1/users/me"));
    const req = fetchMock.mock.calls[0]?.[0] as Request;
    expect(req.headers.get("Authorization")).toBe("Bearer old");
  });

  it("refreshes once on 401 and retries with the new token", async () => {
    fetchMock
      .mockResolvedValueOnce(json(problem(401, "token_expired"), 401))
      .mockResolvedValueOnce(
        json({ access_token: "new", user, expires_in: 900, token_type: "bearer" }),
      )
      .mockResolvedValueOnce(json(user));
    const me = await unwrap(api.GET("/api/v1/users/me"));
    expect(me.email).toBe("ada@example.com");
    const refreshCall = fetchMock.mock.calls[1];
    expect(refreshCall?.[0]).toContain("/api/v1/auth/refresh");
    expect((refreshCall?.[1]?.headers as Record<string, string>)["X-CSRF-Token"]).toBe("csrf-1");
    expect((fetchMock.mock.calls[2]?.[0] as Request).headers.get("Authorization")).toBe(
      "Bearer new",
    );
    expect(useAuth.getState().accessToken).toBe("new");
  });

  it("signs out when the refresh fails", async () => {
    fetchMock
      .mockResolvedValueOnce(json(problem(401, "token_expired"), 401))
      .mockResolvedValueOnce(json(problem(401, "refresh_token_reused"), 401));
    await expect(unwrap(api.GET("/api/v1/users/me"))).rejects.toMatchObject({ status: 401 });
    expect(useAuth.getState().status).toBe("anonymous");
  });

  it("shares one refresh between concurrent 401s", async () => {
    let refreshes = 0;
    fetchMock.mockImplementation((input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes("/auth/refresh")) {
        refreshes += 1;
        return Promise.resolve(
          json({ access_token: "new", user, expires_in: 900, token_type: "bearer" }),
        );
      }
      const auth = input instanceof Request ? input.headers.get("Authorization") : null;
      return Promise.resolve(
        auth === "Bearer new" ? json(user) : json(problem(401, "expired"), 401),
      );
    });
    await Promise.all([unwrap(api.GET("/api/v1/users/me")), unwrap(api.GET("/api/v1/users/me"))]);
    expect(refreshes).toBe(1);
  });

  it("does not refresh for a failed login", async () => {
    useAuth.setState({ status: "anonymous", accessToken: null, user: null });
    fetchMock.mockResolvedValueOnce(json(problem(401, "invalid_credentials"), 401));
    await expect(
      unwrap(api.POST("/api/v1/auth/login", { body: { email: "a@b.co", password: "x" } })),
    ).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("adds the CSRF header to logout", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await authFetch(new Request("http://localhost/api/v1/auth/logout", { method: "POST" }));
    expect((fetchMock.mock.calls[0]?.[0] as Request).headers.get("X-CSRF-Token")).toBe("csrf-1");
  });

  it("treats a missing CSRF cookie as signed out without calling the API", async () => {
    document.cookie = "docuflow_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
    expect(await refreshSession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAuth.getState().status).toBe("anonymous");
  });

  it("wraps network failures as ApiError(0)", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(unwrap(api.GET("/api/v1/users/me"))).rejects.toMatchObject({
      status: 0,
      code: "network_error",
    });
  });
});
