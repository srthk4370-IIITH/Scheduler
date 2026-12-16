import { useState, type DragEvent, type FormEvent } from "react";
import {
  attachFiles,
  correlate,
  createTask,
  deleteTask,
  forgetTask,
  linkTask,
  uncorrelate,
  updateTask,
  useStore,
} from "../lib/store";
import { clock, duration, fromInput, shortDate, toInput } from "../lib/time";
import type { CorrelationType, Subtype, Task, TaskFields, TaskStatus } from "../lib/types";
import { Choice, ConfirmButton, Field, useBusy, useRevealed } from "../ui/fields";

const STATUS: Record<TaskStatus, string> = {
  notscheduled: "Not scheduled",
  pending: "Pending",
  in_progress: "In progress",
  completed: "Completed",
  missed: "Missed",
  archived: "Archived",
};

const when = (iso: string | null) =>
  iso ? `${shortDate(new Date(iso))}, ${clock(new Date(iso))}` : "";

export function Tasks({
  drafting,
  setDrafting,
}: {
  drafting: boolean;
  setDrafting: (on: boolean) => void;
}) {
  const tasks = useStore((s) => s.tasks);
  const source = useStore((s) => s.taskSource);
  const count = useStore((s) => s.taskCount);
  const userTasks = useStore((s) => s.userTasks);
  const [open, setOpen] = useState<string | null>(null);
  const panel = useRevealed<HTMLElement>(drafting ? "new" : open);
  const task = drafting ? null : tasks.find((item) => item.key === open);

  return (
    <div className="split">
      <section>
        <h1>Tasks</h1>
        {source === "browser" && (
          <p className="callout">
            The server has no endpoint that lists tasks yet, so this is the list this browser
            remembers.{" "}
            {count !== null &&
              `The database holds ${count} ${count === 1 ? "task" : "tasks"} for you. `}
            Link a task to its database id to edit it.
          </p>
        )}
        {tasks.length ? (
          <ul className="rows">
            {tasks.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  aria-pressed={item.key === task?.key}
                  data-done={item.status === "completed" || undefined}
                  onClick={() => {
                    setDrafting(false);
                    setOpen(item.key);
                  }}
                >
                  <b>{item.name}</b>
                  <span>{item.category}</span>
                  <span>{duration(item.estimated_duration)}</span>
                  <span>
                    {item.subtype === "deadline" ? `Due ${when(item.deadline)}` : when(item.start)}
                  </span>
                  <span>{item.id === null ? "No id yet" : STATUS[item.status]}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty">
            <p>No tasks yet. Add something with a deadline or a fixed time.</p>
            <button type="button" className="button" onClick={() => setDrafting(true)}>
              Write the first one
            </button>
          </div>
        )}

        <h2>Recurring and open-ended</h2>
        {userTasks.length ? (
          <ul className="rows">
            {userTasks.map((item) => (
              <li key={item.id} className="row-static">
                <b>{item.goal ?? `Recurring ${item.id}`}</b>
                <span>{item.type === 2 ? (item.mandatory ? "Must happen" : "Optional") : "Open-ended"}</span>
                <span>{item.target_duration ? duration(item.target_duration) : "No length"}</span>
                <span>{item.rrule ?? "No repeat rule"}</span>
                <span>{item.anchor_time ? clock(new Date(item.anchor_time)) : "Any time"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="quiet">
            None. The server can list these but has no action to create them yet.
          </p>
        )}
      </section>

      <aside ref={panel} className="editor" aria-label={drafting ? "New task" : "Task"}>
        {drafting ? (
          <TaskForm key="new" onDone={() => setDrafting(false)} />
        ) : task ? (
          <TaskPanel key={task.key} task={task} />
        ) : (
          <p className="quiet">Pick a task to edit it.</p>
        )}
      </aside>
    </div>
  );
}

const SUBTYPES = [
  ["deadline", "Due by"],
  ["fixed_time", "Fixed time"],
] as const;

function TaskForm({ task, onDone }: { task?: Task; onDone?: () => void }) {
  const [name, setName] = useState(task?.name ?? "");
  const [category, setCategory] = useState(task?.category ?? "");
  const [subtype, setSubtype] = useState<Subtype>(task?.subtype ?? "deadline");
  const [deadline, setDeadline] = useState(toInput(task?.deadline));
  const [start, setStart] = useState(toInput(task?.start));
  const [end, setEnd] = useState(toInput(task?.end));
  const [minutes, setMinutes] = useState(task?.estimated_duration ?? 60);
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "notscheduled");
  const [busy, run] = useBusy();
  const fixed = subtype === "fixed_time";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const fields: Omit<TaskFields, "status"> = {
      name: name.trim(),
      category: category.trim(),
      subtype,
      deadline: fixed ? null : fromInput(deadline),
      start: fixed ? fromInput(start) : null,
      end: fixed ? fromInput(end) : null,
      estimated_duration: fixed
        ? Math.round((Date.parse(end) - Date.parse(start)) / 60_000)
        : minutes,
      notes: notes.trim() || null,
    };
    void run(async () => {
      if (!task) {
        if (await createTask(fields)) onDone?.();
        return;
      }
      // Only what changed: the server refuses any start or end in the past,
      // even one that was already stored.
      const same = (field: keyof TaskFields, value: unknown) =>
        ["deadline", "start", "end"].includes(field)
          ? toInput(task[field] as string | null) === toInput(value as string | null)
          : task[field] === value;
      const patch = Object.fromEntries(
        Object.entries({ ...fields, status }).filter(
          ([field, value]) => !same(field as keyof TaskFields, value),
        ),
      );
      if (Object.keys(patch).length) await updateTask(task, patch);
    });
  };

  return (
    <form onSubmit={submit}>
      {!task && <h2>New task</h2>}
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus={!task} />
      </Field>
      <Field label="Category">
        <input value={category} onChange={(e) => setCategory(e.target.value)} required />
      </Field>
      <Choice
        label="Timing"
        name="subtype"
        value={subtype}
        options={SUBTYPES}
        onChange={setSubtype}
      />
      {fixed ? (
        <div className="pair">
          <Field label="Starts">
            <input
              type="datetime-local"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              required
            />
          </Field>
          <Field label="Ends">
            <input
              type="datetime-local"
              min={start}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              required
            />
          </Field>
        </div>
      ) : (
        <div className="pair">
          <Field label="Deadline">
            <input
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              required
            />
          </Field>
          <Field label="Work needed, minutes">
            <input
              type="number"
              min={5}
              step={5}
              value={Number.isNaN(minutes) ? "" : minutes}
              onChange={(e) => setMinutes(e.target.valueAsNumber)}
              required
            />
          </Field>
        </div>
      )}
      <Field label="Notes">
        <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {task && (
        <Field label="Status">
          <select value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
            {Object.entries(STATUS).map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="actions">
        <button className="button primary" disabled={busy}>
          {task ? "Save changes" : "Add task"}
        </button>
        {!task && (
          <button type="button" className="link" onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function TaskPanel({ task }: { task: Task }) {
  if (task.id === null) return <LinkForm task={task} />;
  return (
    <>
      <h2>{task.name}</h2>
      <TaskForm task={task} />
      <Attachments id={task.id} />
      <Links id={task.id} />
      <div className="editor-foot">
        <ConfirmButton confirm="Press again to delete" onConfirm={() => deleteTask(task)}>
          Delete task
        </ConfirmButton>
        <span className="hint">Database id {task.id}</span>
      </div>
    </>
  );
}

function LinkForm({ task }: { task: Task }) {
  const [id, setId] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        linkTask(task.key, Number(id));
      }}
    >
      <h2>{task.name}</h2>
      <p className="quiet">
        The server saved this task but did not say which id it got. Look it up in the tasks table
        and enter it here to edit, delete, link or attach files.
      </p>
      <Field label="Database id">
        <input
          type="number"
          min={1}
          step={1}
          value={id}
          onChange={(e) => setId(e.target.value)}
          required
        />
      </Field>
      <div className="actions">
        <button className="button primary">Link</button>
        <button type="button" className="link" onClick={() => forgetTask(task.key)}>
          Forget in this browser
        </button>
      </div>
    </form>
  );
}

function Attachments({ id }: { id: number }) {
  const [over, setOver] = useState(false);
  const [busy, run] = useBusy();

  const send = (list: FileList | null) => {
    if (list?.length) void run(() => attachFiles(id, [...list]));
  };
  const drag = (event: DragEvent, on: boolean) => {
    event.preventDefault();
    setOver(on);
  };

  return (
    <label
      className="drop"
      data-over={over || undefined}
      onDragOver={(e) => drag(e, true)}
      onDragLeave={(e) => drag(e, false)}
      onDrop={(e) => {
        drag(e, false);
        send(e.dataTransfer.files);
      }}
    >
      <input
        type="file"
        multiple
        accept=".pdf,.docx,.png,.jpg,.jpeg,.txt,.md"
        disabled={busy}
        onChange={(e) => {
          send(e.target.files);
          e.target.value = "";
        }}
      />
      <b>{busy ? "Reading" : "Attach files"}</b>
      <span>
        PDF, Word, image or text, up to 10 MB each. A new upload replaces the text of the last one.
      </span>
    </label>
  );
}

const CORRELATIONS: [CorrelationType, string][] = [
  ["sequential", "comes before"],
  ["exclusion", "never on the same day as"],
  ["grouping", "goes together with"],
];

function Links({ id }: { id: number }) {
  const tasks = useStore((s) => s.tasks);
  const others = tasks.filter((task) => task.id !== null && task.id !== id);
  const [other, setOther] = useState("");
  const [type, setType] = useState<CorrelationType>("sequential");
  // The server cannot list links, so only the ones made here can be shown and removed.
  const [made, setMade] = useState<{ id: number; text: string }[]>([]);
  const [busy, run] = useBusy();

  if (!others.length) return null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const link = await correlate(id, Number(other), type);
      if (link === null) return;
      const verb = CORRELATIONS.find(([value]) => value === type)![1];
      const target = others.find((task) => task.id === Number(other))!;
      setMade((list) => [...list, { id: link, text: `${verb} ${target.name}` }]);
    });
  };

  return (
    <form className="links" onSubmit={submit}>
      <h3>Links</h3>
      {made.map((link) => (
        <p key={link.id}>
          {link.text}{" "}
          <button
            type="button"
            className="link"
            onClick={async () => {
              if (await uncorrelate(link.id)) setMade((l) => l.filter((x) => x.id !== link.id));
            }}
          >
            Remove
          </button>
        </p>
      ))}
      <Field label="This task">
        <select value={type} onChange={(e) => setType(e.target.value as CorrelationType)}>
          {CORRELATIONS.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Other task">
        <select value={other} onChange={(e) => setOther(e.target.value)} required>
          <option value="">Choose one</option>
          {others.map((task) => (
            <option key={task.key} value={task.id!}>
              {task.name}
            </option>
          ))}
        </select>
      </Field>
      <button className="button" disabled={busy}>
        Link them
      </button>
    </form>
  );
}
