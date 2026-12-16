import { useSyncExternalStore } from "react";

/**
 * The wire log: every REST call and socket frame, kept in memory so the backend
 * can be tested from the page. Tokens and API keys are removed before logging.
 */
export type Verdict =
  | "ok" // 2xx, or the change was seen after reading the data again
  | "failed" // the server reported an error
  | "silent" // the server said "done" but nothing changed
  | "unproven"; // the server said "done" and no endpoint can confirm it

export interface WireEntry {
  n: number;
  at: Date;
  channel: "REST" | "WS";
  label: string;
  sent?: unknown;
  got?: unknown;
  status?: number;
  ms?: number;
  verdict?: Verdict;
}

const LIMIT = 200;
const SECRET = new Set(["key", "api_key", "token"]);
let entries: WireEntry[] = [];
let counter = 0;
const listeners = new Set<() => void>();

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, SECRET.has(k) ? "(hidden)" : redact(v)]),
    );
  }
  return value;
}

function publish(next: WireEntry[]) {
  entries = next;
  listeners.forEach((listener) => listener());
}

export function logWire(entry: Omit<WireEntry, "n" | "at">): number {
  const n = ++counter;
  const row = { ...entry, n, at: new Date(), sent: redact(entry.sent), got: redact(entry.got) };
  publish([row, ...entries].slice(0, LIMIT));
  return n;
}

export function updateWire(n: number, patch: Partial<WireEntry>) {
  const clean = "got" in patch ? { ...patch, got: redact(patch.got) } : patch;
  publish(entries.map((entry) => (entry.n === n ? { ...entry, ...clean } : entry)));
}

export const clearWire = () => publish([]);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useWire = () => useSyncExternalStore(subscribe, () => entries);
