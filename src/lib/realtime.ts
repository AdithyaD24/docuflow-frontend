/**
 * WebSocket client for the realtime gateway (backend spec §9, README "Realtime protocol").
 *
 * - Each connection attempt trades the access token for a one-time ticket
 *   (`POST /realtime/ticket`), so no token ever appears in a URL.
 * - Reconnects with exponential backoff and full jitter; rejoins rooms and re-watches jobs,
 *   then emits `reconnected` so views refetch what they missed (`?since=`).
 * - Answers server pings and treats silence as a dead link (a half-open TCP connection never
 *   fires `close` by itself).
 * - Rooms and job watches are reference counted, so two components can share one.
 * - Presence (page + cursor in PDF points) is throttled to 20 Hz, keeping the latest value.
 *
 * Framework-free so it can be unit tested with a fake WebSocket and fake timers.
 */

export type ConnectionState = "idle" | "connecting" | "open" | "reconnecting" | "stopped";

export interface ServerMessage {
  v: number;
  type: string;
  data: Record<string, unknown>;
}

export interface Cursor {
  x: number;
  y: number;
}

/** The subset of `WebSocket` the client needs (lets tests pass a fake). */
export interface SocketLike {
  readyState: number;
  onopen: ((ev: Event) => void) | null;
  onmessage: ((ev: MessageEvent<string>) => void) | null;
  onclose: ((ev: CloseEvent) => void) | null;
  onerror: ((ev: Event) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface RealtimeOptions {
  /** Resolves a fresh one-time ticket; rejects with `{status: 401}` when logged out. */
  getTicket: () => Promise<string>;
  /** WebSocket URL for a ticket. */
  url: (ticket: string) => string;
  createSocket?: (url: string) => SocketLike;
  random?: () => number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  presenceIntervalMs?: number;
}

const OPEN = 1;
export const CLOSE_UNAUTHORIZED = 4401;
const DEFAULT_HEARTBEAT_S = 25;

type Handler = (msg: ServerMessage) => void;

export class RealtimeClient {
  state: ConnectionState = "idle";
  connectionId: string | null = null;
  userId: string | null = null;

  private socket: SocketLike | null = null;
  private attempt = 0;
  private everOpened = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private heartbeatMs = DEFAULT_HEARTBEAT_S * 1000;
  private readonly handlers = new Map<string, Set<Handler>>();
  private readonly stateListeners = new Set<() => void>();
  private readonly rooms = new Map<string, number>();
  private readonly jobs = new Map<string, number>();
  private readonly presence = new Map<
    string,
    {
      page: number | null;
      cursor: Cursor | null;
      timer: ReturnType<typeof setTimeout> | null;
      sentAt: number;
    }
  >();
  private readonly opts: Required<Omit<RealtimeOptions, "getTicket" | "url">> &
    Pick<RealtimeOptions, "getTicket" | "url">;

  constructor(options: RealtimeOptions) {
    this.opts = {
      createSocket: (url) => new WebSocket(url),
      random: Math.random,
      baseDelayMs: 500,
      maxDelayMs: 15_000,
      presenceIntervalMs: 50,
      ...options,
    };
  }

  // ------------------------------------------------------------ lifecycle

  start(): void {
    if (this.state !== "idle" && this.state !== "stopped") return;
    this.attempt = 0;
    void this.connect();
  }

  stop(): void {
    this.setState("stopped");
    this.clearTimers();
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.onclose = null;
      s.close(1000, "client stopped");
    }
  }

  /** Reconnect now (e.g. the browser came back online) instead of waiting for the backoff. */
  nudge(): void {
    if (this.state !== "reconnecting") return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    void this.connect();
  }

  private async connect(): Promise<void> {
    if (this.state === "stopped") return;
    this.setState(this.everOpened ? "reconnecting" : "connecting");
    let ticket: string;
    try {
      ticket = await this.opts.getTicket();
    } catch (err) {
      if ((err as { status?: number }).status === 401) return this.stop(); // logged out
      return this.scheduleRetry();
    }
    if (this.stopped()) return; // stop() ran while the ticket was in flight
    const socket = this.opts.createSocket(this.opts.url(ticket));
    this.socket = socket;
    socket.onmessage = (ev) => this.receive(socket, ev.data);
    socket.onclose = () => this.closed(socket);
    socket.onerror = () => undefined; // `close` follows and drives the retry
  }

  private stopped(): boolean {
    return this.state === "stopped";
  }

  private closed(socket: SocketLike): void {
    if (this.socket !== socket) return;
    this.socket = null;
    this.connectionId = null;
    this.clearTimers();
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (this.state === "stopped") return;
    this.setState(this.everOpened ? "reconnecting" : "connecting");
    const cap = Math.min(this.opts.maxDelayMs, this.opts.baseDelayMs * 2 ** this.attempt);
    this.attempt += 1;
    const delay = Math.round(this.opts.random() * cap); // full jitter: no thundering herd
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, delay);
  }

  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.watchdog) clearTimeout(this.watchdog);
    this.retryTimer = null;
    this.watchdog = null;
    for (const p of this.presence.values()) {
      if (p.timer) clearTimeout(p.timer);
      p.timer = null;
    }
  }

  /** Close the socket if the server goes quiet for 2.5 heartbeats. */
  private armWatchdog(): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => {
      const s = this.socket;
      if (!s) return;
      s.close(4000, "heartbeat lost");
      this.closed(s); // a dead link may take minutes to report `close`; don't wait for it
    }, this.heartbeatMs * 2.5);
  }

  private receive(socket: SocketLike, raw: string): void {
    if (this.socket !== socket) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const msg = asMessage(parsed);
    if (!msg) return;
    this.armWatchdog();
    if (msg.type === "ping") return this.send({ type: "pong" });
    if (msg.type === "ready") return this.onReady(msg);
    this.emit(msg);
  }

  private onReady(msg: ServerMessage): void {
    const reconnected = this.everOpened;
    this.connectionId = typeof msg.data.connection_id === "string" ? msg.data.connection_id : null;
    const user = msg.data.user as { id?: unknown } | undefined;
    this.userId = typeof user?.id === "string" ? user.id : null;
    const hb = Number(msg.data.heartbeat_seconds);
    this.heartbeatMs = (Number.isFinite(hb) && hb > 0 ? hb : DEFAULT_HEARTBEAT_S) * 1000;
    this.attempt = 0;
    this.everOpened = true;
    this.setState("open");
    this.armWatchdog();
    for (const id of this.rooms.keys()) this.send({ type: "join", document_id: id });
    for (const id of this.jobs.keys()) this.send({ type: "job.watch", job_id: id });
    for (const [id, p] of this.presence) {
      if (this.rooms.has(id)) this.flushPresence(id, p);
    }
    this.emit(msg);
    if (reconnected) this.emit({ v: 1, type: "reconnected", data: {} });
  }

  private send(message: Record<string, unknown>): void {
    if (this.socket?.readyState === OPEN && this.state === "open") {
      this.socket.send(JSON.stringify(message));
    }
  }

  // ------------------------------------------------------------ subscriptions

  /** Listen for a message type (`*` for every message). Returns an unsubscribe function. */
  on(type: string, handler: Handler): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  private emit(msg: ServerMessage): void {
    for (const h of this.handlers.get(msg.type) ?? []) h(msg);
    for (const h of this.handlers.get("*") ?? []) h(msg);
  }

  onState(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    for (const l of this.stateListeners) l();
  }

  /** Join a document room (reference counted). Returns the matching leave. */
  join(documentId: string): () => void {
    const n = this.rooms.get(documentId) ?? 0;
    this.rooms.set(documentId, n + 1);
    if (n === 0) this.send({ type: "join", document_id: documentId });
    let left = false;
    return () => {
      if (left) return;
      left = true;
      const count = (this.rooms.get(documentId) ?? 1) - 1;
      if (count > 0) return void this.rooms.set(documentId, count);
      this.rooms.delete(documentId);
      const p = this.presence.get(documentId);
      if (p?.timer) clearTimeout(p.timer);
      this.presence.delete(documentId);
      this.send({ type: "leave", document_id: documentId });
    };
  }

  watchJob(jobId: string): () => void {
    const n = this.jobs.get(jobId) ?? 0;
    this.jobs.set(jobId, n + 1);
    if (n === 0) this.send({ type: "job.watch", job_id: jobId });
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const count = (this.jobs.get(jobId) ?? 1) - 1;
      if (count > 0) return void this.jobs.set(jobId, count);
      this.jobs.delete(jobId);
      this.send({ type: "job.unwatch", job_id: jobId });
    };
  }

  /** Where I am in a joined document. Sent at most every `presenceIntervalMs`, latest wins. */
  updatePresence(documentId: string, page: number | null, cursor: Cursor | null): void {
    if (!this.rooms.has(documentId)) return;
    let p = this.presence.get(documentId);
    if (!p) {
      p = { page, cursor, timer: null, sentAt: -Infinity };
      this.presence.set(documentId, p);
    }
    p.page = page;
    p.cursor = cursor;
    if (p.timer) return; // a trailing send is already scheduled with the newest values
    const wait = p.sentAt + this.opts.presenceIntervalMs - Date.now();
    if (wait <= 0) return this.flushPresence(documentId, p);
    const entry = p;
    p.timer = setTimeout(() => {
      entry.timer = null;
      this.flushPresence(documentId, entry);
    }, wait);
  }

  private flushPresence(
    documentId: string,
    p: { page: number | null; cursor: Cursor | null; sentAt: number },
  ): void {
    p.sentAt = Date.now();
    this.send({
      type: "presence.update",
      document_id: documentId,
      page: p.page,
      cursor: p.cursor ? { x: round(p.cursor.x), y: round(p.cursor.y) } : null,
    });
  }
}

function asMessage(value: unknown): ServerMessage | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.type !== "string") return null;
  const data =
    typeof v.data === "object" && v.data !== null ? (v.data as Record<string, unknown>) : {};
  return { v: typeof v.v === "number" ? v.v : 1, type: v.type, data };
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Same-origin `/ws` (proxied by Vite in dev and nginx in prod) unless VITE_WS_URL says otherwise. */
export function websocketUrl(ticket: string, base = import.meta.env.VITE_WS_URL): string {
  const root =
    base && base.length > 0
      ? base
      : `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws`;
  return `${root}?ticket=${encodeURIComponent(ticket)}`;
}
