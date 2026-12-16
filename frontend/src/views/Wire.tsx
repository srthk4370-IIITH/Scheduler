import { useState, type FormEvent } from "react";
import { BACKEND_URL } from "../lib/api";
import { sendRaw, useStore } from "../lib/store";
import { clearWire, useWire, type Verdict, type WireEntry } from "../lib/wire";
import { Field, useBusy } from "../ui/fields";

const VERDICT: Record<Verdict, string> = {
  ok: "Confirmed",
  failed: "Failed",
  silent: "Said done, changed nothing",
  unproven: "Said done, not checkable",
};

function verdictText({ channel, verdict }: WireEntry) {
  if (!verdict) return "Waiting";
  // Only socket actions are checked by reading the data again.
  return channel === "REST" && verdict === "ok" ? "OK" : VERDICT[verdict];
}

const inHours = (hours: number) => {
  const date = new Date(Date.now() + hours * 3_600_000);
  date.setMinutes(0, 0, 0);
  return date.toISOString();
};

/** One ready-made payload for every action in _handle_ws_action. */
const TEMPLATES: Record<string, () => unknown> = {
  "task.create": () => ({
    name: "Lab report",
    category: "study",
    subtype: "deadline",
    deadline: inHours(48),
    estimated_duration: 90,
    notes: null,
  }),
  "task.update": () => ({ id: 1, estimated_duration: 120 }),
  "task.delete": () => ({ id: 1 }),
  "task.correlate": () => ({ id1: 1, id2: 2, corr: "sequential" }),
  "task.uncorrelate": () => ({ id: 1 }),
  "schedule.move": () => ({ id: 1, new_time: inHours(3) }),
  "schedule.lock": () => ({ id: 1, lock: true }),
  "block.create": () => ({ start_time: inHours(1), end_time: inHours(2) }),
  "block.update": () => ({ id: 1, data: { part_description: "Lunch" } }),
  "block.delete": () => ({ id: 1 }),
  "goal.create": () => ({ title: "Finish the semester", description: "" }),
  "goal.update": () => ({ id: 1, field: "title", updated: "New title" }),
  "goal.delete": () => ({ id: 1 }),
};

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/** Every request and reply, plus a way to send any action by hand. */
export function Wire({ onClose }: { onClose: () => void }) {
  const entries = useWire();
  return (
    <section className="wire" aria-label="Wire log">
      <div className="wire-log">
        <div className="wire-head">
          <h2>Wire log</h2>
          <span className="hint">{BACKEND_URL}</span>
          <button type="button" className="link" onClick={clearWire}>
            Clear
          </button>
          <button type="button" className="link" onClick={onClose}>
            Close
          </button>
        </div>
        {entries.length ? (
          <ol>
            {entries.map((entry) => (
              <li key={entry.n}>
                <details>
                  <summary data-verdict={entry.verdict}>
                    <time>{entry.at.toLocaleTimeString([], { hour12: false })}</time>
                    <span>{entry.channel}</span>
                    <b>{entry.label}</b>
                    <span>{entry.status || ""}</span>
                    <span>{entry.ms === undefined ? "" : `${entry.ms} ms`}</span>
                    <em>{verdictText(entry)}</em>
                  </summary>
                  {entry.sent !== undefined && <pre>{`sent ${pretty(entry.sent)}`}</pre>}
                  {entry.got !== undefined && <pre>{`got ${pretty(entry.got)}`}</pre>}
                </details>
              </li>
            ))}
          </ol>
        ) : (
          <p className="quiet">Nothing sent yet.</p>
        )}
      </div>
      <Sender />
    </section>
  );
}

function Sender() {
  const open = useStore((s) => s.conn === "open");
  const [action, setAction] = useState("task.create");
  const [payload, setPayload] = useState(() => pretty(TEMPLATES["task.create"]()));
  const [problem, setProblem] = useState("");
  const [busy, run] = useBusy();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch (error) {
      setProblem(`Not valid JSON: ${(error as Error).message}`);
      return;
    }
    setProblem("");
    void run(() => sendRaw(action, parsed));
  };

  return (
    <form className="wire-send" onSubmit={submit}>
      <h2>Send an action</h2>
      <Field label="Action">
        <select
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPayload(pretty(TEMPLATES[e.target.value]()));
            setProblem("");
          }}
        >
          {Object.keys(TEMPLATES).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </Field>
      <Field label="Payload" hint={problem || undefined}>
        <textarea
          className="code"
          rows={7}
          spellCheck={false}
          value={payload}
          onChange={(e) => setPayload(e.target.value)}
        />
      </Field>
      <button className="button primary" disabled={busy || !open}>
        {open ? "Send" : "Not connected"}
      </button>
    </form>
  );
}
