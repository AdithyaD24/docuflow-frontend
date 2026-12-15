import { expect, test, type Page, type Route } from "@playwright/test";

import { mockAnnotations } from "./mockAnnotations";
import { DOC_ID, documentBody, mockBackend, user } from "./mockApi";

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const TOKEN = "s3cr3t-share-token-AbCdEfGhIjKlMnOpQrSt";

async function mockJob(page: Page, id: string, jobType: string, result: Record<string, unknown>) {
  await page.route(`**/api/v1/jobs/${id}`, (r) =>
    json(r, {
      id,
      job_type: jobType,
      status: "succeeded",
      progress: 100,
      document_id: DOC_ID,
      result,
      error: null,
      created_at: "2026-12-15T00:00:00Z",
      started_at: null,
      finished_at: null,
    }),
  );
}

async function openViewer(page: Page, role: "viewer" | "editor" | "owner" = "owner") {
  await mockBackend(page, 3, { role });
  const log = await mockAnnotations(page);
  await page.goto(`/d/${DOC_ID}`);
  await expect(page.getByRole("region", { name: "Page 1 of 3" })).toBeVisible();
  return log;
}

test("redaction: mark an area, then apply it permanently as a job", async ({ page }) => {
  let redactBody: unknown;
  await page.route(`**/api/v1/documents/${DOC_ID}/redact`, (r) => {
    redactBody = r.request().postDataJSON();
    return json(r, { job_id: "job-redact" }, 202);
  });
  await mockJob(page, "job-redact", "redact", { version_number: 2, purged_versions: [1] });
  const log = await openViewer(page);

  await page.getByRole("button", { name: "Security" }).click();
  const apply = page.getByRole("button", { name: /Apply redactions/ });
  await expect(apply).toBeDisabled();
  await page.getByRole("button", { name: "Mark area for redaction" }).click();

  const region = page.getByRole("region", { name: "Page 1 of 3" });
  await expect(region.locator("canvas")).not.toHaveClass(/opacity-0/, { timeout: 15_000 });
  const p = await region.boundingBox();
  if (!p) throw new Error("page not visible");
  await page.mouse.move(p.x + 60, p.y + 300);
  await page.mouse.down();
  await page.mouse.move(p.x + 200, p.y + 360, { steps: 4 });
  await page.mouse.up();

  await expect.poll(() => log.annotations.size).toBe(1);
  const [mark] = [...log.annotations.values()];
  expect(mark.type).toBe("redaction");
  expect((mark.geometry as { rects: number[][] }).rects).toHaveLength(1);

  await expect(apply).toHaveText(/Apply redactions \(1\)/);
  await apply.click();
  const dialog = page.getByRole("dialog", { name: "Apply redactions?" });
  await expect(dialog.getByRole("checkbox", { name: /Delete earlier versions/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Redact permanently" }).click();
  await expect(page.getByText("Redacted into version 2")).toBeVisible();
  expect(redactBody).toEqual({ purge_history: true });
});

test("viewers can't mark redactions or share", async ({ page }) => {
  await openViewer(page, "viewer");
  await page.getByRole("button", { name: "Security" }).click();
  await expect(page.getByRole("button", { name: /Mark text for redaction/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Mark area for redaction/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Apply redactions/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Share", exact: true })).toBeDisabled();
});

test("protect with password: the password goes in the export request only", async ({ page }) => {
  let exportBody: unknown;
  await page.route(`**/api/v1/documents/${DOC_ID}/export`, (r) => {
    exportBody = r.request().postDataJSON();
    return json(r, { job_id: "job-protect" }, 202);
  });
  await mockJob(page, "job-protect", "export", { flatten: false, protected: true });
  await page.route("**/api/v1/jobs/job-protect/download", (r) =>
    json(r, {
      url: "http://storage.test/protected.pdf",
      file_name: "Annual report (protected).pdf",
      expires_in: 300,
    }),
  );
  await openViewer(page);
  await page.route("http://storage.test/protected.pdf", (r) =>
    r.fulfill({
      status: 200,
      body: "%PDF-1.7\n%%EOF\n",
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="Annual report (protected).pdf"',
      },
    }),
  );

  await page.getByRole("button", { name: "Security" }).click();
  await page.getByRole("button", { name: "Protect with password" }).click();
  const dialog = page.getByRole("dialog", { name: /password-protected copy/ });
  await dialog.getByLabel("Password", { exact: true }).fill("hunter22");
  await dialog.getByLabel("Confirm password").fill("hunter2");
  await dialog.getByRole("button", { name: "Encrypt and download" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(/don't match/);
  expect(exportBody).toBeUndefined();

  await dialog.getByLabel("Confirm password").fill("hunter22");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Encrypt and download" }).click();
  expect((await download).suggestedFilename()).toBe("Annual report (protected).pdf");
  expect(exportBody).toEqual({ flatten: false, password: "hunter22" });
});

test("share dialog: invite by email, create a password link, revoke it", async ({ page }) => {
  const access = {
    owner: { id: user.id, name: user.name, email: user.email },
    people: [] as Record<string, unknown>[],
    links: [] as Record<string, unknown>[],
  };
  const sent: { method: string; path: string; body: unknown }[] = [];
  await page.route(`**/api/v1/documents/${DOC_ID}/access`, (r) => json(r, access));
  await page.route(`**/api/v1/documents/${DOC_ID}/permissions`, (r) => {
    const body = r.request().postDataJSON() as { email: string; role: string };
    sent.push({ method: "POST", path: "permissions", body });
    const perm = {
      id: "perm-1",
      person: null,
      email: body.email,
      role: body.role,
      expires_at: null,
      via_link: false,
      created_at: "2026-12-15T00:00:00Z",
    };
    access.people.push(perm);
    return json(r, perm, 201);
  });
  await page.route(`**/api/v1/documents/${DOC_ID}/share-links`, (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>;
    sent.push({ method: "POST", path: "share-links", body });
    const link = {
      id: "link-1",
      role: body.role,
      has_password: Boolean(body.password),
      expires_at: body.expires_at ?? null,
      revoked_at: null,
      created_at: "2026-12-15T00:00:00Z",
    };
    access.links.push(link);
    return json(r, { ...link, token: TOKEN }, 201);
  });
  await page.route(`**/api/v1/documents/${DOC_ID}/share-links/link-1`, (r) => {
    sent.push({ method: r.request().method(), path: "share-links/link-1", body: null });
    access.links = access.links.map((l) => ({ ...l, revoked_at: "2026-12-15T01:00:00Z" }));
    return r.fulfill({ status: 204 });
  });
  await openViewer(page);

  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /Share “Annual report.pdf”/ });
  await expect(dialog.getByText("Only you can open this document.")).toBeVisible();

  await dialog.getByLabel("Email address to invite").fill("new@example.com");
  await dialog.getByLabel("Role for the invitation").selectOption("editor");
  await dialog.getByRole("button", { name: "Invite" }).click();
  await expect(page.getByText("Invitation sent to new@example.com")).toBeVisible();
  await expect(dialog.getByText("Invitation pending")).toBeVisible();

  await dialog.getByLabel("Role for the link").selectOption("commenter");
  await dialog.getByLabel("Link password (optional)").fill("abc");
  await expect(dialog.getByRole("button", { name: "Create link" })).toBeDisabled();
  await dialog.getByLabel("Link password (optional)").fill("open-sesame");
  await dialog.getByRole("button", { name: "Create link" }).click();
  const url = dialog.getByLabel("New share link");
  await expect(url).toHaveValue(new RegExp(`/s#${TOKEN}$`));
  await expect(dialog.getByLabel("Password protected")).toBeVisible();

  await dialog.getByRole("button", { name: "Revoke link" }).click();
  await expect(dialog.getByText(/^Revoked/)).toBeVisible();
  expect(sent).toEqual([
    { method: "POST", path: "permissions", body: { email: "new@example.com", role: "editor" } },
    {
      method: "POST",
      path: "share-links",
      body: { role: "commenter", password: "open-sesame", expires_at: null },
    },
    { method: "DELETE", path: "share-links/link-1", body: null },
  ]);
});

test("a guest opens a password link read-only; the token never leaves the fragment", async ({
  page,
}) => {
  const stats = await mockBackend(page, 3);
  await page.route("**/api/v1/auth/refresh", (r) =>
    json(r, { type: "about:blank", title: "Unauthorized", status: 401, code: "no_session" }, 401),
  );
  const seen: { url: string; body: unknown; shareHeader: string | undefined }[] = [];
  const record = (r: Route) =>
    seen.push({
      url: r.request().url(),
      body: r.request().postDataJSON() as unknown,
      shareHeader: r.request().headers()["x-share-token"],
    });
  await page.route("**/api/v1/share/info", (r) => {
    record(r);
    return json(r, {
      document_name: "Annual report.pdf",
      role: "viewer",
      requires_password: true,
      expires_at: null,
    });
  });
  await page.route("**/api/v1/share/open", (r) => {
    record(r);
    const { password } = r.request().postDataJSON() as { password?: string };
    if (password !== "open-sesame") {
      return json(
        r,
        { type: "about:blank", title: "Wrong password", status: 401, code: "wrong_password" },
        401,
      );
    }
    return json(r, {
      document_id: DOC_ID,
      document_name: "Annual report.pdf",
      role: "viewer",
      mode: "guest",
      share_token: "guest-jwt",
      expires_in: 3600,
    });
  });
  await page.route("**/api/v1/share/session/document", (r) => {
    record(r);
    return json(r, documentBody(3, stats.fileSize, "viewer"));
  });
  await page.route("**/api/v1/share/session/view", (r) => {
    record(r);
    return json(r, {
      url: "http://storage.test/doc.pdf?sig=guest",
      expires_in: 300,
      version_number: 1,
      size_bytes: stats.fileSize,
    });
  });
  await page.route("**/api/v1/share/session/annotations", (r) => {
    record(r);
    return json(r, { items: [], synced_at: "2026-12-15T00:00:00Z" });
  });

  await page.goto(`/s#${TOKEN}`);
  await expect(page.getByRole("heading", { name: "Annual report.pdf" })).toBeVisible();
  await page.getByLabel("Link password").fill("wrong-one");
  await page.getByRole("button", { name: "Open document" }).click();
  await expect(page.getByRole("alert")).toHaveText("That password isn't right.");

  await page.getByLabel("Link password").fill("open-sesame");
  await page.getByRole("button", { name: "Open document" }).click();
  await expect(page.getByRole("region", { name: "Page 1 of 3" })).toBeVisible();
  await expect(page.getByText("View only")).toBeVisible();
  await expect(page.getByRole("button", { name: "Annotate" })).toHaveCount(0);

  for (const s of seen) expect(s.url).not.toContain(TOKEN);
  const bodies = seen.filter((s) => s.url.includes("/share/info") || s.url.includes("/share/open"));
  for (const s of bodies) expect(s.body).toMatchObject({ token: TOKEN });
  const session = seen.filter((s) => s.url.includes("/share/session/"));
  expect(session.length).toBeGreaterThanOrEqual(2);
  for (const s of session) expect(s.shareHeader).toBe("guest-jwt");
});

test("a signed-in person opening a link lands in the normal viewer", async ({ page }) => {
  await mockBackend(page, 3);
  await mockAnnotations(page);
  await page.route("**/api/v1/share/info", (r) =>
    json(r, {
      document_name: "Annual report.pdf",
      role: "commenter",
      requires_password: false,
      expires_at: null,
    }),
  );
  await page.route("**/api/v1/share/open", (r) =>
    json(r, {
      document_id: DOC_ID,
      document_name: "Annual report.pdf",
      role: "commenter",
      mode: "member",
      share_token: null,
      expires_in: null,
    }),
  );
  await page.goto(`/s#${TOKEN}`);
  await expect(page).toHaveURL(new RegExp(`/d/${DOC_ID}$`));
  await expect(page.getByRole("region", { name: "Page 1 of 3" })).toBeVisible();
});

test("an expired or revoked link explains itself", async ({ page }) => {
  await mockBackend(page, 3);
  await page.route("**/api/v1/share/info", (r) =>
    json(r, { type: "about:blank", title: "Not found", status: 404, code: "link_not_found" }, 404),
  );
  await page.goto(`/s#${TOKEN}`);
  await expect(page.getByRole("heading", { name: "This link doesn't work anymore" })).toBeVisible();
});
