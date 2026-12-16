// Shapes exactly as backend/src/endpoints returns them today.

export type Mode = "leisure" | "balance" | "attack";
export type LlmProvider = "openai" | "anthropic" | "gemini";
export type Subtype = "deadline" | "fixed_time";
export type TaskStatus =
  | "notscheduled"
  | "pending"
  | "in_progress"
  | "completed"
  | "missed"
  | "archived";
export type CorrelationType = "sequential" | "exclusion" | "grouping";

export interface Instance {
  id: number;
  task_id_1: number | null;
  task_id_2: number | null;
  planned_start: string;
  planned_end: string;
  actual_start: string | null;
  actual_end: string | null;
  part_description: string | null;
  fragment_index: number | null;
  status: TaskStatus;
  locked: boolean;
}

export interface Goal {
  id: number;
  title: string;
  description: string;
}

export interface UserTask {
  id: number;
  type: number;
  mandatory: boolean | null;
  anchor_time: string | null;
  rrule: string | null;
  target_duration: number | null;
  goal: string | null;
}

export interface Profile {
  email: string;
  username: string;
  current_mode: Mode;
  sleep_window: number;
  preferences: Record<string, unknown>;
  llm_provider: LlmProvider | null;
  llm_model: string | null;
  key_last4: string | null;
  min_fragment_minutes: number;
}

export interface ProfileResponse {
  user: Profile;
  task_counts: { type_1: number; type_2_3: number };
}

export interface TaskFields {
  name: string;
  category: string;
  subtype: Subtype;
  deadline: string | null;
  start: string | null;
  end: string | null;
  estimated_duration: number;
  notes: string | null;
  status: TaskStatus;
}

export interface Task extends TaskFields {
  /** Null when this browser created the task and the server never told us its id. */
  id: number | null;
  /** Stable key for React and for the local list. */
  key: string;
}
