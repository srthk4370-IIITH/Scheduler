import { useState, type FormEvent } from "react";
import {
  createBlock,
  deleteBlock,
  lockInstance,
  moveInstance,
  updateBlock,
  useStore,
} from "../lib/store";
import { clock, duration, fromInput, shortDate, toInput } from "../lib/time";
import type { Instance } from "../lib/types";
import { kindOf, nameOf } from "../lib/week";
import { ConfirmButton, Field, useBusy, useRevealed } from "../ui/fields";
import { isMovable } from "./Plan";

const KIND = { task: "Task session", recurring: "Recurring", block: "Blocked time" };

/** The side panel: the selected item, or what is coming up and what has no slot. */
export function Inspector({
  item,
  onSelect,
}: {
  item: Instance | null;
  onSelect: (id: number | null) => void;
}) {
  const panel = useRevealed<HTMLElement>(item?.id ?? null);
  return (
    <aside ref={panel} className="inspector" aria-label="Details">
      {item ? (
        // Remounts when the server's copy changes, so the fields never show old values.
        <Details
          key={`${item.id}${item.planned_start}${item.planned_end}${item.part_description}`}
          item={item}
          onClose={() => onSelect(null)}
        />
      ) : (
        <Overview onSelect={onSelect} />
      )}
    </aside>
  );
}

function Details({ item, onClose }: { item: Instance; onClose: () => void }) {
  const tasks = useStore((s) => s.tasks);
  const userTasks = useStore((s) => s.userTasks);
  const [start, setStart] = useState(toInput(item.planned_start));
  const [end, setEnd] = useState(toInput(item.planned_end));
  const [label, setLabel] = useState(item.part_description ?? "");
  const [busy, run] = useBusy();
  const kind = kindOf(item);
  const isBlock = kind === "block";
  const minutes = (Date.parse(item.planned_end) - Date.parse(item.planned_start)) / 60_000;

  const save = (event: FormEvent) => {
    event.preventDefault();
    const planned_start = fromInput(start)!;
    void run<unknown>(() =>
      isBlock
        ? updateBlock(item.id, {
            planned_start,
            planned_end: fromInput(end)!,
            part_description: label,
          })
        : moveInstance(item, new Date(planned_start)),
    );
  };

  return (
    <>
      <div className="inspector-head">
        <h2>{nameOf(item, tasks, userTasks)}</h2>
        <button type="button" className="link" onClick={onClose}>
          Close
        </button>
      </div>
      <dl className="facts">
        <div>
          <dt>Kind</dt>
          <dd data-kind={kind}>{KIND[kind]}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{item.status.replace("_", " ")}</dd>
        </div>
        <div>
          <dt>Length</dt>
          <dd>{duration(minutes)}</dd>
        </div>
        {item.fragment_index !== null && (
          <div>
            <dt>Part</dt>
            <dd>{item.fragment_index}</dd>
          </div>
        )}
        <div>
          <dt>Instance id</dt>
          <dd>{item.id}</dd>
        </div>
      </dl>

      <form onSubmit={save}>
        {isBlock && (
          <Field label="Label">
            <input value={label} onChange={(e) => setLabel(e.target.value)} />
          </Field>
        )}
        <Field
          label="Starts"
          hint={!isBlock && !isMovable(item) ? "Locked, running and finished items stay put." : undefined}
        >
          <input
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            disabled={!isBlock && !isMovable(item)}
            required
          />
        </Field>
        {isBlock && (
          <Field label="Ends">
            <input
              type="datetime-local"
              min={start}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              required
            />
          </Field>
        )}
        <div className="actions">
          <button className="button primary" disabled={busy || (!isBlock && !isMovable(item))}>
            {isBlock ? "Save block" : "Move"}
          </button>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => run(() => lockInstance(item.id, !item.locked))}
          >
            {item.locked ? "Unlock" : "Lock"}
          </button>
          {isBlock && (
            <ConfirmButton
              confirm="Press again to delete"
              disabled={busy}
              onConfirm={() => run(() => deleteBlock(item.id))}
            >
              Delete
            </ConfirmButton>
          )}
        </div>
      </form>
    </>
  );
}

function Overview({ onSelect }: { onSelect: (id: number) => void }) {
  const instances = useStore((s) => s.instances);
  const tasks = useStore((s) => s.tasks);
  const userTasks = useStore((s) => s.userTasks);
  const now = Date.now();
  const next = instances.filter((item) => Date.parse(item.planned_end) > now).slice(0, 4);
  const scheduled = new Set(instances.map((item) => item.task_id_1));
  const unplaced = tasks.filter(
    (task) =>
      !["completed", "archived"].includes(task.status) &&
      (task.id === null || !scheduled.has(task.id)),
  );

  return (
    <>
      <h2>Up next</h2>
      {next.length ? (
        <ul className="lines">
          {next.map((item) => (
            <li key={item.id}>
              <button type="button" data-kind={kindOf(item)} onClick={() => onSelect(item.id)}>
                <b>{nameOf(item, tasks, userTasks)}</b>
                <span>
                  {shortDate(new Date(item.planned_start))}, {clock(new Date(item.planned_start))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">Nothing planned. Drag down any day to block time.</p>
      )}

      <h2>Without a slot</h2>
      {unplaced.length ? (
        <ul className="lines">
          {unplaced.map((task) => (
            <li key={task.key}>
              <a href="#tasks">
                <b>{task.name}</b>
                <span>
                  {duration(task.estimated_duration)}
                  {task.deadline && `, due ${shortDate(new Date(task.deadline))}`}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">Every task you have added has a place.</p>
      )}

      <BlockForm />
    </>
  );
}

/** The same thing as dragging on the sheet, for touch and keyboard. */
function BlockForm() {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, run] = useBusy();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await createBlock(new Date(start), new Date(end));
      if (result.ok) {
        setStart("");
        setEnd("");
      }
    });
  };

  return (
    <form className="block-form" onSubmit={submit}>
      <h2>Block time</h2>
      <Field label="From">
        <input
          type="datetime-local"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          required
        />
      </Field>
      <Field label="To">
        <input
          type="datetime-local"
          min={start}
          value={end}
          onChange={(e) => setEnd(e.target.value)}
          required
        />
      </Field>
      <button className="button" disabled={busy}>
        Block it
      </button>
    </form>
  );
}
