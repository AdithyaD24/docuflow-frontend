/**
 * An in-memory realtime gateway with the backend's protocol (tickets, ready, join/joined,
 * presence, pings, `{v, type, data}` events) built on Playwright's WebSocket routing. One hub
 * can serve several pages, even in different browser contexts, so two "people" see each
 * other's changes. `down()` drops every socket and refuses new ones until `up()`.
 */
import type { Page, WebSocketRoute } from "@playwright/test";

type Json = Record<string, unknown>;

interface Conn {
  ws: WebSocketRoute;
  id: string;
  user: { id: string; name: string };
  rooms: Map<string, Json>;
}

export class MockHub {
  private conns = new Set<Conn>();
  private isDown = false;
  private seq = 0;
  /** Every message clients sent, for assertions. */
  readonly received: { user: string; message: Json }[] = [];

  get connections(): number {
    return this.conns.size;
  }

  async attach(page: Page, user: { id: string; name: string }): Promise<void> {
    await page.route("**/api/v1/realtime/ticket", (route) =>
      this.isDown
        ? route.fulfill({ status: 503, contentType: "application/json", body: "{}" })
        : route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ticket: `ticket-${String(++this.seq)}`, expires_in: 60 }),
          }),
    );
    await page.routeWebSocket(/\/ws(\?.*)?$/, (ws) => {
      if (this.isDown) {
        void ws.close({ code: 1013, reason: "down" });
        return;
      }
      const conn: Conn = { ws, id: `conn-${String(++this.seq)}`, user, rooms: new Map() };
      this.conns.add(conn);
      ws.onMessage((raw) => this.handle(conn, String(raw)));
      ws.onClose(() => this.gone(conn));
      this.send(conn, "ready", {
        connection_id: conn.id,
        user,
        heartbeat_seconds: 25,
      });
    });
  }

  private send(conn: Conn, type: string, data: Json): void {
    conn.ws.send(JSON.stringify({ v: 1, type, data }));
  }

  private handle(conn: Conn, raw: string): void {
    const msg = JSON.parse(raw) as Json;
    this.received.push({ user: conn.user.name, message: msg });
    const doc = typeof msg.document_id === "string" ? msg.document_id : "";
    switch (msg.type) {
      case "ping":
        return this.send(conn, "pong", {});
      case "join": {
        if (!conn.rooms.has(doc)) {
          const entry = {
            document_id: doc,
            connection_id: conn.id,
            user: conn.user,
            page: null,
            cursor: null,
          };
          conn.rooms.set(doc, entry);
          this.broadcast(doc, "presence.join", entry);
        }
        const presence = [...this.conns]
          .map((c) => c.rooms.get(doc))
          .filter((e): e is Json => e !== undefined);
        return this.send(conn, "joined", { document_id: doc, presence });
      }
      case "leave":
        this.leave(conn, doc);
        return this.send(conn, "left", { document_id: doc, reason: "requested" });
      case "presence.update": {
        const entry = conn.rooms.get(doc);
        if (!entry) return;
        Object.assign(entry, { page: msg.page ?? null, cursor: msg.cursor ?? null });
        return this.broadcast(doc, "presence.update", entry);
      }
      default:
        return;
    }
  }

  private leave(conn: Conn, doc: string): void {
    const entry = conn.rooms.get(doc);
    if (!entry) return;
    conn.rooms.delete(doc);
    this.broadcast(doc, "presence.leave", {
      document_id: doc,
      connection_id: conn.id,
      user: conn.user,
    });
  }

  private gone(conn: Conn): void {
    if (!this.conns.delete(conn)) return;
    for (const doc of [...conn.rooms.keys()]) this.leave(conn, doc);
  }

  /** What the API publishes to `doc:{id}` after a commit. */
  broadcast(documentId: string, type: string, data: Json): void {
    for (const c of this.conns) if (c.rooms.has(documentId)) this.send(c, type, data);
  }

  /** What the API publishes to `user:{id}`. */
  toUser(userId: string, type: string, data: Json): void {
    for (const c of this.conns) if (c.user.id === userId) this.send(c, type, data);
  }

  /** Drop every connection (as a gateway restart or network loss would) and refuse new ones. */
  down(): void {
    this.isDown = true;
    for (const c of [...this.conns]) {
      this.gone(c);
      void c.ws.close({ code: 1012, reason: "restart" });
    }
  }

  up(): void {
    this.isDown = false;
  }
}

/** The inbox endpoints, empty unless items are pushed into the returned list. */
export async function mockInbox(page: Page): Promise<Json[]> {
  const items: Json[] = [];
  await page.route("**/api/v1/notifications**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/read")) {
      for (const n of items) n.read_at ??= new Date().toISOString();
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"unread_count":0}',
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items,
        next_cursor: null,
        unread_count: items.filter((n) => !n.read_at).length,
      }),
    });
  });
  return items;
}
