import { useSyncExternalStore } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { ApiError, rest, setTokenSource } from "./api";
import { firebaseAuth, googleProvider } from "./firebase";
import { Socket, type ConnState } from "./socket";
import { updateWire, type Verdict } from "./wire";
import type {
  CorrelationType,
  Goal,
  Instance,
  Profile,
  ProfileResponse,
  Task,
  TaskFields,
  UserTask,
} from "./types";

export type StepName =
  | "session"
  | "profile"
  | "schedule"
  | "tasks"
  | "recurring"
  | "goals"
  | "live";

export interface Step {
  name: StepName;
  label: string;
  state: "waiting" | "running" | "done" | "failed";
  error?: string;
}

export interface Notice {
  key: number;
  tone: "ok" | "warn" | "error";
  text: string;
}

export interface State {
  phase: "restoring" | "signed-out" | "booting" | "onboarding" | "ready";
  user: User | null;
  steps: Step[];
  profile: Profile | null;
  taskCount: number | null;
  instances: Instance[];
  tasks: Task[];
  /** "server" once GET /tasks/{token} exists. Until then the list lives in this browser. */
  taskSource: "server" | "browser";
  userTasks: UserTask[];
  goals: Goal[];
  conn: ConnState;
  notice: Notice | null;
}

const freshSteps = (): Step[] =>
  (
    [
      ["session", "Session"],
      ["profile", "Profile"],
      ["schedule", "Schedule"],
      ["tasks", "Tasks"],
      ["recurring", "Recurring work"],
      ["goals", "Goals"],
      ["live", "Live connection"],
    ] as const
  ).map(([name, label]) => ({ name, label, state: "waiting" }));

const empty = (): State => ({
  phase: "restoring",
  user: null,
  steps: freshSteps(),
  profile: null,
  taskCount: null,
  instances: [],
  tasks: [],
  taskSource: "browser",
  userTasks: [],
  goals: [],
  conn: "off",
  notice: null,
});

let state: State = empty();
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** `select` must return something already in the state, not a new object. */
export const useStore = <T>(select: (state: State) => T): T =>
  useSyncExternalStore(subscribe, () => select(state));

let noticeKey = 0;
export const notify = (tone: Notice["tone"], text: string) =>
  set({ notice: { key: ++noticeKey, tone, text } });
export const dismissNotice = () => set({ notice: null });

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// ---------------------------------------------------------------- local tasks
// There is no endpoint that lists Type 1 tasks yet, and task.create does not
// return an id. Tasks made here are remembered per user so they can still be
// seen, linked to their database id, and tested.

const localKey = () => `scheduler.tasks.${state.user?.uid}`;

function readLocalTasks(): Task[] {
  try {
    return JSON.parse(localStorage.getItem(localKey()) ?? "[]") as Task[];
  } catch {
    return [];
  }
}

function writeLocalTasks(tasks: Task[]) {
  if (state.taskSource !== "browser") return;
  localStorage.setItem(localKey(), JSON.stringify(tasks));
  set({ tasks });
}

// ---------------------------------------------------------------- reads

type Part = "profile" | "schedule" | "tasks" | "recurring" | "goals";
const ALL: Part[] = ["profile", "schedule", "tasks", "recurring", "goals"];
let tasksEndpointMissing = false;

const load: Record<Part, () => Promise<void>> = {
  async profile() {
    const data = await rest<ProfileResponse>("GET", "/profile/:token");
    set({ profile: data.user, taskCount: data.task_counts.type_1 });
  },
  async schedule() {
    const data = await rest<{ instances: Instance[] }>("GET", "/schedule/:token");
    set({ instances: data.instances });
  },
  async tasks() {
    if (!tasksEndpointMissing) {
      try {
        const data = await rest<{ tasks: (TaskFields & { id: number })[] }>("GET", "/tasks/:token");
        set({
          taskSource: "server",
          tasks: data.tasks.map((task) => ({ ...task, key: `t${task.id}` })),
        });
        return;
      } catch (error) {
        if (!(error instanceof ApiError && [404, 405].includes(error.status))) throw error;
        tasksEndpointMissing = true;
      }
    }
    set({ taskSource: "browser", tasks: readLocalTasks() });
  },
  async recurring() {
    const data = await rest<{ user_tasks: UserTask[] }>("GET", "/user-tasks/:token");
    set({ userTasks: data.user_tasks });
  },
  async goals() {
    const data = await rest<{ goals: Goal[] }>("GET", "/goals/:token");
    set({ goals: data.goals });
  },
};

/** Resolves to false if any part could not be read. */
async function refresh(parts: Part[] = ALL) {
  const results = await Promise.allSettled(parts.map((part) => load[part]()));
  return results.every((result) => result.status === "fulfilled");
}

export async function reload() {
  tasksEndpointMissing = false;
  if (await refresh()) notify("ok", "Everything read again.");
  else notify("error", "Some data could not be read. The wire log has the details.");
}

// ---------------------------------------------------------------- session

const socket = new Socket(
  (conn) => set({ conn }),
  () => void refresh(),
);

const patchStep = (name: StepName, patch: Partial<Step>) =>
  set({ steps: state.steps.map((item) => (item.name === name ? { ...item, ...patch } : item)) });

async function runStep(name: StepName, work: () => Promise<unknown>) {
  patchStep(name, { state: "running", error: undefined });
  try {
    await work();
    patchStep(name, { state: "done" });
    return true;
  } catch (error) {
    patchStep(name, { state: "failed", error: messageOf(error) });
    return false;
  }
}

let onboardingDone = true;

export async function boot() {
  const user = state.user;
  if (!user) return;
  tasksEndpointMissing = false;
  onboardingDone = true;
  socket.close();
  set({ phase: "booting", steps: freshSteps() });

  // The session call creates the user row, so everything else waits for it.
  const session = await runStep("session", async () => {
    const data = await rest<{ onboarding_done: boolean }>("POST", "/auth/:token");
    onboardingDone = data.onboarding_done;
  });
  if (!session) return;

  let clean = true;
  for (const part of ALL) {
    if (state.user !== user) return;
    clean = (await runStep(part, load[part])) && clean;
  }
  if (state.user !== user) return;
  clean = (await runStep("live", () => socket.open())) && clean;
  if (clean) {
    // Long enough to see the last ring light up.
    window.setTimeout(() => {
      if (state.user === user && state.phase === "booting") enter();
    }, 450);
  }
}

/** Leave the loading screen, even if some steps failed. */
export const enter = () => set({ phase: onboardingDone ? "ready" : "onboarding" });

function begin(user: User | null) {
  if (!user) {
    socket.close();
    set({ ...empty(), phase: "signed-out" });
    return;
  }
  if (state.user?.uid === user.uid) return;
  setTokenSource(() => user.getIdToken());
  set({ ...empty(), user, phase: "booting" });
  void boot();
}

let signingUp = false;

export function watchAuth() {
  if (!firebaseAuth) {
    set({ phase: "signed-out" });
    return () => {};
  }
  return onAuthStateChanged(firebaseAuth, (user) => {
    if (!signingUp) begin(user);
  });
}

function requireAuth() {
  if (!firebaseAuth) throw new Error("Firebase is not configured. Fill in frontend/.env first.");
  return firebaseAuth;
}

export const signIn = async (email: string, password: string) =>
  void (await signInWithEmailAndPassword(requireAuth(), email, password));

export const signInWithGoogle = async () =>
  void (await signInWithPopup(requireAuth(), googleProvider));

export const resetPassword = async (email: string) => sendPasswordResetEmail(requireAuth(), email);

/**
 * The backend reads `username` from the token's `name` claim and the column is
 * NOT NULL. Email accounts have no name by default, so set one and mint a new
 * token before the first backend call.
 */
export async function signUp(name: string, email: string, password: string) {
  const auth = requireAuth();
  signingUp = true;
  try {
    const { user } = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(user, { displayName: name });
    await user.getIdToken(true);
  } finally {
    signingUp = false;
    begin(auth.currentUser);
  }
}

export async function signOut() {
  socket.close();
  if (firebaseAuth) await firebaseSignOut(firebaseAuth);
}

export async function deleteAccount() {
  try {
    const result = await rest<{ success: boolean }>("DELETE", "/auth/:token");
    if (!result.success) throw new Error("The server could not delete the account.");
    localStorage.removeItem(localKey());
    await signOut();
  } catch (error) {
    notify("error", messageOf(error));
  }
}

// ---------------------------------------------------------------- writes

interface ActOptions {
  parts: Part[];
  /** Compares the data before and after. Leave out when nothing readable would change. */
  proof?: (before: State, after: State) => boolean;
  done: string;
}

interface ActResult {
  ok: boolean;
  data?: unknown;
}

/**
 * Today the backend answers {"message": "done"} even when a handler returned
 * False. So after each action the data is read again and compared, and the
 * notice says what really happened.
 */
async function act(action: string, payload: unknown, options: ActOptions): Promise<ActResult> {
  const before = state;
  try {
    const reply = await socket.request(action, payload);
    if (reply.error) {
      notify("error", reply.error);
      return { ok: false };
    }
    const read = await refresh(options.parts);
    let verdict: Verdict = reply.data ? "ok" : "unproven";
    if (read && options.proof) verdict = options.proof(before, state) ? "ok" : "silent";
    updateWire(reply.entry, { verdict });

    if (verdict === "silent") {
      notify("warn", `The server answered "done" to ${action}, but nothing changed.`);
      return { ok: false, data: reply.data };
    }
    if (verdict === "ok") notify("ok", options.done);
    else notify("warn", `The server answered "done" to ${action}, but that cannot be confirmed yet.`);
    return { ok: true, data: reply.data };
  } catch (error) {
    notify("error", messageOf(error));
    return { ok: false };
  }
}

const findInstance = (from: State, id: number) => from.instances.find((item) => item.id === id);
const sameTime = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b) && Date.parse(a!) === Date.parse(b!);

// Tasks

const DATES = ["deadline", "start", "end"];

function matches(task: TaskFields | undefined, fields: Partial<TaskFields>) {
  if (!task) return false;
  return Object.entries(fields).every(([field, value]) => {
    const now = task[field as keyof TaskFields];
    return now === value || (DATES.includes(field) && sameTime(now as string, value as string));
  });
}

export async function createTask(fields: Omit<TaskFields, "status">) {
  const result = await act("task.create", fields, {
    parts: ["profile", "tasks"],
    proof: (before, after) => (after.taskCount ?? 0) > (before.taskCount ?? 0),
    done: `Added ${fields.name}.`,
  });
  if (result.ok) {
    const id = typeof result.data === "number" ? result.data : null;
    writeLocalTasks([
      ...state.tasks,
      { ...fields, status: "notscheduled", id, key: crypto.randomUUID() },
    ]);
  }
  return result.ok;
}

export async function updateTask(task: Task, fields: Partial<TaskFields>) {
  if (task.id === null) return false;
  const result = await act(
    "task.update",
    { id: task.id, ...fields },
    {
      parts: ["tasks", "schedule"],
      proof:
        state.taskSource === "server"
          ? (_, after) => matches(after.tasks.find((item) => item.id === task.id), fields)
          : undefined,
      done: `Saved ${fields.name ?? task.name}.`,
    },
  );
  if (result.ok) {
    writeLocalTasks(state.tasks.map((t) => (t.key === task.key ? { ...t, ...fields } : t)));
  }
  return result.ok;
}

export async function deleteTask(task: Task) {
  const result = await act(
    "task.delete",
    { id: task.id },
    {
      parts: ["profile", "tasks", "schedule"],
      proof: (before, after) => (after.taskCount ?? 0) < (before.taskCount ?? 0),
      done: `Deleted ${task.name}.`,
    },
  );
  if (result.ok) forgetTask(task.key);
  return result.ok;
}

/** Browser list only: drop the entry without touching the server. */
export const forgetTask = (key: string) =>
  writeLocalTasks(state.tasks.filter((task) => task.key !== key));

/** Browser list only: record the database id, so update, delete and upload work. */
export const linkTask = (key: string, id: number) =>
  writeLocalTasks(state.tasks.map((task) => (task.key === key ? { ...task, id } : task)));

export async function attachFiles(taskId: number, files: File[]) {
  const form = new FormData();
  files.forEach((file) => form.append("files", file));
  try {
    await rest("POST", `/tasks/:token/${taskId}/attachments`, form);
    notify("ok", `The server read ${files.length === 1 ? files[0].name : `${files.length} files`}.`);
  } catch (error) {
    notify("error", messageOf(error));
  }
}

/** Returns the correlation id, or null while the backend does not send it. */
export async function correlate(id1: number, id2: number, corr: CorrelationType) {
  const result = await act("task.correlate", { id1, id2, corr }, { parts: [], done: "Linked." });
  return typeof result.data === "number" ? result.data : null;
}

export const uncorrelate = async (id: number) =>
  (await act("task.uncorrelate", { id }, { parts: [], done: "Link removed." })).ok;

// Schedule

/** Moves on screen at once, then settles on whatever the server has stored. */
export async function moveInstance(item: Instance, start: Date) {
  const iso = start.toISOString();
  const length = Date.parse(item.planned_end) - Date.parse(item.planned_start);
  const end = new Date(start.getTime() + length).toISOString();
  set({
    instances: state.instances.map((i) =>
      i.id === item.id ? { ...i, planned_start: iso, planned_end: end } : i,
    ),
  });
  const result = await act(
    "schedule.move",
    { id: item.id, new_time: iso },
    {
      parts: ["schedule"],
      proof: (_, after) => sameTime(findInstance(after, item.id)?.planned_start, iso),
      done: "Moved.",
    },
  );
  if (!result.ok && !(await refresh(["schedule"]))) {
    // The server cannot be read, so put it back by hand.
    set({ instances: state.instances.map((i) => (i.id === item.id ? item : i)) });
  }
  return result.ok;
}

export const lockInstance = (id: number, lock: boolean) =>
  act(
    "schedule.lock",
    { id, lock },
    {
      parts: ["schedule"],
      proof: (_, after) => findInstance(after, id)?.locked === lock,
      done: lock ? "Locked." : "Unlocked.",
    },
  );

export const createBlock = (start: Date, end: Date) =>
  act(
    "block.create",
    { start_time: start.toISOString(), end_time: end.toISOString() },
    {
      parts: ["schedule"],
      proof: (before, after) => after.instances.length > before.instances.length,
      done: "Time blocked.",
    },
  );

export const deleteBlock = (id: number) =>
  act(
    "block.delete",
    { id },
    {
      parts: ["schedule"],
      proof: (_, after) => !findInstance(after, id),
      done: "Block removed.",
    },
  );

export const updateBlock = (
  id: number,
  data: { planned_start: string; planned_end: string; part_description: string },
) =>
  act(
    "block.update",
    { id, data },
    {
      parts: ["schedule"],
      proof: (_, after) => {
        const now = findInstance(after, id);
        return (
          sameTime(now?.planned_start, data.planned_start) &&
          sameTime(now?.planned_end, data.planned_end) &&
          now?.part_description === data.part_description
        );
      },
      done: "Block saved.",
    },
  );

// Goals

export const createGoal = (title: string, description: string) =>
  act(
    "goal.create",
    { title, description },
    {
      parts: ["goals"],
      proof: (before, after) => after.goals.length > before.goals.length,
      done: `Added ${title}.`,
    },
  );

export const updateGoal = (id: number, field: "title" | "description", updated: string) =>
  act(
    "goal.update",
    { id, field, updated },
    {
      parts: ["goals"],
      proof: (_, after) => after.goals.find((goal) => goal.id === id)?.[field] === updated,
      done: "Goal saved.",
    },
  );

export const deleteGoal = (id: number) =>
  act(
    "goal.delete",
    { id },
    {
      parts: ["goals"],
      proof: (_, after) => !after.goals.some((goal) => goal.id === id),
      done: "Goal deleted.",
    },
  );

// Profile

export type ProfilePatch = Partial<Omit<Profile, "email" | "username" | "key_last4">> & {
  onboarding_completed?: boolean;
};

export async function saveProfile(data: ProfilePatch) {
  try {
    await rest("PUT", "/profile/:token", data);
    await refresh(["profile"]);
    notify("ok", "Saved.");
    return true;
  } catch (error) {
    notify("error", messageOf(error));
    return false;
  }
}

/** The key is sent once and never kept in the page. */
export async function saveLlmKey(key: string) {
  try {
    await rest("PUT", "/user/llm-key/:token", { key });
    await refresh(["profile"]);
    const stored = state.profile?.key_last4 === key.slice(-4);
    if (stored) notify("ok", "Key stored.");
    else notify("warn", "The server accepted the key, but the profile does not show it.");
    return stored;
  } catch (error) {
    notify("error", messageOf(error));
    return false;
  }
}

export async function finishOnboarding(data: ProfilePatch) {
  if (await saveProfile({ ...data, onboarding_completed: true })) set({ phase: "ready" });
}
export const skipOnboarding = () => set({ phase: "ready" });

/** For the wire panel: send anything, then read everything again. */
export async function sendRaw(action: string, payload: unknown) {
  try {
    await socket.request(action, payload);
    await refresh();
  } catch (error) {
    notify("error", messageOf(error));
  }
}
