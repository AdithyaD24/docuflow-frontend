import { describe, expect, it } from "vitest";

import { passwordProblem } from "../security/password";
import {
  describeActivity,
  expiryFromDate,
  linkState,
  shareUrl,
  tokenFromHash,
  type Activity,
  type ShareLink,
} from "./api";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_xyz";

function link(over: Partial<ShareLink> = {}): ShareLink {
  return {
    id: "l1",
    role: "viewer",
    has_password: false,
    expires_at: null,
    revoked_at: null,
    created_at: "2026-12-01T00:00:00Z",
    ...over,
  };
}

function activity(action: string, metadata: Record<string, unknown> = {}): Activity {
  return {
    id: "a1",
    action,
    actor: null,
    document_id: null,
    metadata,
    created_at: "2026-12-01T00:00:00Z",
  };
}

describe("share link URLs", () => {
  it("puts the token in the fragment, never the path or query", () => {
    const url = shareUrl(TOKEN, "https://app.example");
    expect(url).toBe(`https://app.example/s#${TOKEN}`);
    const parsed = new URL(url);
    expect(parsed.pathname).toBe("/s");
    expect(parsed.search).toBe("");
  });

  it("reads the token back from the hash", () => {
    expect(tokenFromHash(`#${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromHash(`#t=${TOKEN}`)).toBe(TOKEN);
  });

  it("rejects empty or truncated hashes", () => {
    expect(tokenFromHash("")).toBeNull();
    expect(tokenFromHash("#")).toBeNull();
    expect(tokenFromHash("#abc")).toBeNull();
  });
});

describe("linkState", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  it("is active without revocation or a past expiry", () => {
    expect(linkState(link(), now)).toBe("active");
    expect(linkState(link({ expires_at: "2027-01-01T00:00:00Z" }), now)).toBe("active");
  });
  it("is expired after its expiry", () => {
    expect(linkState(link({ expires_at: "2026-12-14T00:00:00Z" }), now)).toBe("expired");
  });
  it("revocation wins over expiry", () => {
    expect(
      linkState(
        link({ revoked_at: "2026-12-10T00:00:00Z", expires_at: "2026-12-01T00:00:00Z" }),
        now,
      ),
    ).toBe("revoked");
  });
});

describe("expiryFromDate", () => {
  it("is null when no date is chosen", () => {
    expect(expiryFromDate("")).toBeNull();
    expect(expiryFromDate("garbage")).toBeNull();
  });
  it("means the end of that day, local time", () => {
    const iso = expiryFromDate("2027-03-04");
    expect(iso).not.toBeNull();
    const d = new Date(iso ?? "");
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2027, 2, 4, 23]);
  });
});

describe("describeActivity", () => {
  it("describes sharing events with their role", () => {
    expect(
      describeActivity(activity("document.invited", { email: "a@b.co", role: "editor" })),
    ).toBe("invited a@b.co as editor");
    expect(describeActivity(activity("share_link.created", { role: "viewer" }))).toBe(
      "created a viewer share link",
    );
    expect(
      describeActivity(activity("document.permission_changed", { from: "viewer", to: "editor" })),
    ).toBe("changed someone's access from viewer to editor");
  });
  it("names the page operation behind a new version", () => {
    expect(
      describeActivity(activity("document.version_created", { job_type: "redact", version: 3 })),
    ).toBe("applied permanent redactions (version 3)");
  });
  it("falls back to a readable action name", () => {
    expect(describeActivity(activity("document.something_new"))).toBe("document something new");
  });
});

describe("passwordProblem", () => {
  it("needs at least 6 characters", () => {
    expect(passwordProblem("abc", "abc")).toMatch(/at least 6/);
  });
  it("needs both fields to match", () => {
    expect(passwordProblem("secret1", "secret2")).toMatch(/match/);
  });
  it("accepts a good password", () => {
    expect(passwordProblem("secret123", "secret123")).toBeNull();
  });
  it("caps the length", () => {
    const long = "x".repeat(129);
    expect(passwordProblem(long, long)).toMatch(/at most 128/);
  });
});
