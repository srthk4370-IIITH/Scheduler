import { useState, type FormEvent } from "react";
import { createGoal, deleteGoal, updateGoal, useStore } from "../lib/store";
import type { Goal } from "../lib/types";
import { ConfirmButton, Field, useBusy } from "../ui/fields";

export function Goals() {
  const goals = useStore((s) => s.goals);
  return (
    <div className="split">
      <section>
        <h1>Goals</h1>
        <p className="lead">Reminders of where this is heading. They never move your schedule.</p>
        {goals.length ? (
          <ul className="goals">
            {goals.map((goal) => (
              <GoalRow key={`${goal.id}${goal.title}${goal.description}`} goal={goal} />
            ))}
          </ul>
        ) : (
          <div className="empty">
            <p>No goals yet. Write one on the right.</p>
          </div>
        )}
      </section>
      <aside className="editor" aria-label="New goal">
        <NewGoal />
      </aside>
    </div>
  );
}

function GoalRow({ goal }: { goal: Goal }) {
  const [title, setTitle] = useState(goal.title);
  const [description, setDescription] = useState(goal.description);
  const [busy, run] = useBusy();
  const dirty = title !== goal.title || description !== goal.description;

  // goal.update takes one field per message, so two edits are two messages.
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (title !== goal.title && !(await updateGoal(goal.id, "title", title)).ok) return;
      if (description !== goal.description) await updateGoal(goal.id, "description", description);
    });
  };

  return (
    <li>
      <form onSubmit={save}>
        <input
          className="goal-title"
          aria-label="Goal"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
        <textarea
          aria-label={`Details for ${goal.title}`}
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="actions">
          <button className="button" disabled={!dirty || busy}>
            Save
          </button>
          <ConfirmButton
            confirm="Press again to delete"
            disabled={busy}
            onConfirm={() => run(() => deleteGoal(goal.id))}
          >
            Delete
          </ConfirmButton>
        </div>
      </form>
    </li>
  );
}

function NewGoal() {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [busy, run] = useBusy();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await createGoal(title.trim(), description.trim());
      if (result.ok) {
        setTitle("");
        setDescription("");
      }
    });
  };

  return (
    <form onSubmit={submit}>
      <h2>New goal</h2>
      <Field label="Goal">
        <input value={title} onChange={(e) => setTitle(e.target.value)} required />
      </Field>
      <Field label="Details">
        <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <button className="button primary" disabled={busy}>
        Add goal
      </button>
    </form>
  );
}
