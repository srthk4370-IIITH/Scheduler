import { BACKEND_URL, getToken } from "./api";
import { logWire, updateWire } from "./wire";

export type ConnState = "off" | "connecting" | "open" | "retrying";

export interface Reply {
  error?: string;
  message?: string;
  /** Not sent by the backend yet. Used as the new row's id once it is. */
  data?: unknown;
  /** Log row, so the caller can attach a verdict after reading the data again. */
  entry: number;
}

interface Pending {
  id: string;
  action: string;
  payload: unknown;
  resolve: (reply: Reply) => void;
  reject: (error: Error) => void;
}

interface InFlight extends Pending {
  entry: number;
  started: number;
  timer: number;
}

const REPLY_TIMEOUT = 12_000;

/**
 * Speaks the protocol in backend/src/connection.py:
 *   connect  /ws/{token}
 *   send     {"action": "...", "payload": {...}}
 *   receive  {"message": "done"} or {"error": "..."}
 *
 * Replies carry no request id, so only one request is in flight at a time and
 * the next reply belongs to it. An `id` is sent anyway: the backend ignores it
 * today, and once it is echoed back, replies are matched on it.
 */
export class Socket {
  private ws: WebSocket | null = null;
  private queue: Pending[] = [];
  private current: InFlight | null = null;
  private attempts = 0;
  private retryTimer = 0;
  private wanted = false;
  private onState: (state: ConnState) => void;
  private onChange: () => void;

  /** `onChange` runs when data may be stale: after a reconnect or a pushed event. */
  constructor(onState: (state: ConnState) => void, onChange: () => void) {
    this.onState = onState;
    this.onChange = onChange;
  }

  async open(): Promise<void> {
    this.wanted = true;
    window.clearTimeout(this.retryTimer);
    this.onState(this.attempts ? "retrying" : "connecting");

    let token: string;
    try {
      token = await getToken();
    } catch (error) {
      if (this.wanted) this.retry();
      throw error;
    }
    if (!this.wanted) return;

    const url = `${BACKEND_URL.replace(/^http/, "ws")}/ws/${encodeURIComponent(token)}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    const entry = logWire({ channel: "WS", label: "connect /ws/:token" });

    return new Promise((resolve, reject) => {
      let opened = false;
      ws.onopen = () => {
        opened = true;
        const again = this.attempts > 0;
        this.attempts = 0;
        updateWire(entry, { verdict: "ok" });
        this.onState("open");
        if (again) this.onChange();
        this.pump();
        resolve();
      };
      ws.onmessage = (event) => this.receive(String(event.data));
      ws.onclose = (event) => {
        if (this.ws !== ws) return;
        this.ws = null;
        if (opened) {
          logWire({
            channel: "WS",
            label: `closed, code ${event.code}`,
            got: event.reason || undefined,
            verdict: "failed",
          });
        } else {
          updateWire(entry, {
            verdict: "failed",
            got: `Refused, close code ${event.code}. The server is not running, or it rejected the token.`,
          });
        }
        this.drop("The connection closed before the server replied.");
        this.retry();
        if (!opened) reject(new Error("The server refused the live connection."));
      };
    });
  }

  close() {
    this.wanted = false;
    this.attempts = 0;
    window.clearTimeout(this.retryTimer);
    const ws = this.ws;
    this.ws = null;
    this.drop("Signed out.");
    ws?.close();
    this.onState("off");
  }

  request(action: string, payload: unknown): Promise<Reply> {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("Not connected to the server, so nothing was sent."));
    }
    return new Promise((resolve, reject) => {
      this.queue.push({ id: crypto.randomUUID(), action, payload, resolve, reject });
      this.pump();
    });
  }

  private retry() {
    this.onState("retrying");
    this.attempts += 1;
    const delay = Math.min(15_000, 800 * 2 ** (this.attempts - 1));
    this.retryTimer = window.setTimeout(() => void this.open().catch(() => {}), delay);
  }

  private pump() {
    if (this.current || this.ws?.readyState !== WebSocket.OPEN) return;
    const next = this.queue.shift();
    if (!next) return;
    const { id, action, payload } = next;
    this.ws.send(JSON.stringify({ id, action, payload }));
    this.current = {
      ...next,
      started: performance.now(),
      entry: logWire({ channel: "WS", label: action, sent: payload }),
      timer: window.setTimeout(() => this.timeOut(), REPLY_TIMEOUT),
    };
  }

  private receive(raw: string) {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw);
    } catch {
      message = { message: raw };
    }

    const current = this.current;
    const isEvent = message.type === "evt";
    const isStale = message.id !== undefined && message.id !== current?.id;
    if (!current || isEvent || isStale) {
      logWire({ channel: "WS", label: "pushed by server", got: message, verdict: "ok" });
      if (isEvent) this.onChange();
      return;
    }

    window.clearTimeout(current.timer);
    this.current = null;
    updateWire(current.entry, {
      got: message,
      ms: Math.round(performance.now() - current.started),
      verdict: message.error ? "failed" : "unproven",
    });
    current.resolve({ ...message, entry: current.entry } as Reply);
    this.pump();
  }

  /**
   * A late reply would be mistaken for the answer to the next request, because
   * replies have no id. Reconnecting is the only way to be sure.
   */
  private timeOut() {
    this.fail(
      "No reply in 12 seconds. If Scheduler is open in another tab, the reply went there.",
    );
    this.ws?.close();
  }

  private fail(reason: string) {
    const current = this.current;
    if (!current) return;
    window.clearTimeout(current.timer);
    this.current = null;
    updateWire(current.entry, { got: reason, verdict: "failed" });
    current.reject(new Error(reason));
  }

  private drop(reason: string) {
    this.fail(reason);
    this.queue.splice(0).forEach((item) => item.reject(new Error(reason)));
  }
}
