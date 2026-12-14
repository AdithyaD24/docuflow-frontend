import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RealtimeClient, websocketUrl, type ServerMessage, type SocketLike } from "./realtime";

class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent<string>) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  sent: Record<string, unknown>[] = [];
  closedWith: number | null = null;

  constructor(readonly url: string) {}

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(code = 1000) {
    this.closedWith = code;
    this.readyState = 3;
  }
  /** Server side. */
  ready(connectionId = "c1", heartbeat = 25) {
    this.readyState = 1;
    this.push("ready", {
      connection_id: connectionId,
      user: { id: "u1", name: "Ada" },
      heartbeat_seconds: heartbeat,
    });
  }
  push(type: string, data: Record<string, unknown> = {}) {
    this.onmessage?.({ data: JSON.stringify({ v: 1, type, data }) } as MessageEvent<string>);
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({ code: 1006 } as CloseEvent);
  }
  types() {
    return this.sent.map((m) => m.type);
  }
}

function setup(opts: { ticket?: () => Promise<string> } = {}) {
  const sockets: FakeSocket[] = [];
  let n = 0;
  const getTicket = vi.fn(opts.ticket ?? (() => Promise.resolve(`t${String(++n)}`)));
  const client = new RealtimeClient({
    getTicket,
    url: (t) => `ws://x/ws?ticket=${t}`,
    createSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
    random: () => 1, // deterministic: the full backoff
  });
  const last = () => {
    const s = sockets.at(-1);
    if (!s) throw new Error("no socket yet");
    return s;
  };
  return { client, sockets, last, getTicket };
}

/** Let the ticket promise resolve and the socket be created. */
async function flush() {
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("RealtimeClient", () => {
  it("connects with a fresh one-time ticket and reports state", async () => {
    const { client, last, getTicket } = setup();
    const states: string[] = [];
    client.onState(() => states.push(client.state));
    client.start();
    await flush();
    expect(last().url).toBe("ws://x/ws?ticket=t1");
    last().ready("abc");
    expect(client.state).toBe("open");
    expect(client.connectionId).toBe("abc");
    expect(client.userId).toBe("u1");
    expect(states).toEqual(["connecting", "open"]);
    expect(getTicket).toHaveBeenCalledTimes(1);
  });

  it("joins rooms (ref-counted), rejoins after a drop and announces the reconnect", async () => {
    const { client, sockets, last } = setup();
    const events: string[] = [];
    client.on("*", (m: ServerMessage) => events.push(m.type));
    client.start();
    await flush();
    const leaveA = client.join("doc1"); // queued until the socket is ready
    const leaveB = client.join("doc1");
    last().ready();
    expect(last().sent).toEqual([{ type: "join", document_id: "doc1" }]);

    last().drop();
    expect(client.state).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(500); // first retry: base delay
    expect(sockets).toHaveLength(2);
    expect(sockets[1]?.url).toBe("ws://x/ws?ticket=t2"); // never reuse a ticket
    last().ready("c2");
    expect(last().types()).toEqual(["join"]);
    expect(events).toEqual(["ready", "ready", "reconnected"]);

    leaveA();
    leaveA(); // idempotent
    expect(last().types()).toEqual(["join"]); // still one holder
    leaveB();
    expect(last().sent.at(-1)).toEqual({ type: "leave", document_id: "doc1" });
  });

  it("backs off exponentially with a cap, and resets after a good connection", async () => {
    const { client, sockets, last } = setup();
    client.start();
    await flush();
    const delays = [500, 1000, 2000, 4000, 8000, 15000, 15000];
    for (const delay of delays) {
      last().drop();
      await vi.advanceTimersByTimeAsync(delay - 1);
      const before = sockets.length;
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets.length).toBe(before + 1);
    }
    last().ready();
    last().drop();
    await vi.advanceTimersByTimeAsync(500);
    expect(client.state).toBe("reconnecting");
    expect(sockets).toHaveLength(delays.length + 2);
  });

  it("answers pings and reconnects when the server goes silent", async () => {
    const { client, sockets, last } = setup();
    client.start();
    await flush();
    last().ready("c1", 1);
    last().push("ping");
    expect(last().sent).toEqual([{ type: "pong" }]);
    await vi.advanceTimersByTimeAsync(2400);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200); // 2.5 heartbeats without a word
    expect(sockets[0]?.closedWith).toBe(4000);
    expect(client.state).toBe("reconnecting");
  });

  it("stops for good when the session is gone (ticket 401)", async () => {
    const { client, sockets } = setup({
      ticket: () => Promise.reject(Object.assign(new Error("no"), { status: 401 })),
    });
    client.start();
    await flush();
    expect(client.state).toBe("stopped");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(0);
  });

  it("retries when the ticket request fails for other reasons; nudge skips the wait", async () => {
    let fail = true;
    const { client, sockets } = setup({
      ticket: () => (fail ? Promise.reject(new Error("offline")) : Promise.resolve("ok")),
    });
    client.start();
    await flush();
    expect(sockets).toHaveLength(0);
    fail = false;
    await vi.advanceTimersByTimeAsync(500);
    expect(sockets).toHaveLength(1);
    sockets[0]?.ready();
    sockets[0]?.drop();
    client.nudge(); // e.g. the browser's `online` event
    await flush();
    expect(sockets).toHaveLength(2);
  });

  it("throttles presence to the interval and always sends the latest position", async () => {
    const { client, last } = setup();
    client.start();
    await flush();
    last().ready();
    client.updatePresence("doc1", 0, null); // not joined: ignored
    expect(last().sent).toEqual([]);
    client.join("doc1");
    client.updatePresence("doc1", 1, { x: 10.04, y: 20 });
    client.updatePresence("doc1", 1, { x: 11, y: 21 });
    client.updatePresence("doc1", 2, { x: 12.26, y: 22 });
    expect(last().sent.filter((m) => m.type === "presence.update")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(50);
    const updates = last().sent.filter((m) => m.type === "presence.update");
    expect(updates).toEqual([
      { type: "presence.update", document_id: "doc1", page: 1, cursor: { x: 10, y: 20 } },
      { type: "presence.update", document_id: "doc1", page: 2, cursor: { x: 12.3, y: 22 } },
    ]);
  });

  it("watches jobs (ref-counted) and ignores junk frames", async () => {
    const { client, last } = setup();
    const seen: ServerMessage[] = [];
    client.on("job.progress", (m) => seen.push(m));
    client.start();
    await flush();
    last().ready();
    const stop = client.watchJob("j1");
    client.watchJob("j1");
    expect(last().sent).toEqual([{ type: "job.watch", job_id: "j1" }]);
    last().onmessage?.({ data: "not json" } as MessageEvent<string>);
    last().onmessage?.({ data: "[1,2]" } as MessageEvent<string>);
    last().onmessage?.({ data: '{"type":"job.progress"}' } as MessageEvent<string>);
    expect(seen).toEqual([{ v: 1, type: "job.progress", data: {} }]);
    stop();
    expect(last().sent).toHaveLength(1);
  });

  it("stop() closes the socket and never reconnects", async () => {
    const { client, sockets, last } = setup();
    client.start();
    await flush();
    last().ready();
    client.stop();
    expect(sockets[0]?.closedWith).toBe(1000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);
    expect(client.state).toBe("stopped");
  });
});

describe("websocketUrl", () => {
  it("uses the page origin unless configured", () => {
    expect(websocketUrl("a b")).toBe(`ws://${window.location.host}/ws?ticket=a%20b`);
    expect(websocketUrl("t", "wss://rt.example/ws")).toBe("wss://rt.example/ws?ticket=t");
  });
});
