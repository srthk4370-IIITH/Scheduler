import { addDays, atMinute, SLOT_MINUTES, SLOTS_PER_DAY, startOfDay } from "./time";
import type { SlatKind } from "../scene/drum";
import type { State } from "./store";
import type { Instance } from "./types";

export type ItemKind = "task" | "recurring" | "block";

export const kindOf = (item: Instance): ItemKind =>
  item.task_id_1 !== null ? "task" : item.task_id_2 !== null ? "recurring" : "block";

/** GET /schedule returns ids only, so names are looked up where they are known. */
export function nameOf(item: Instance, tasks: State["tasks"], userTasks: State["userTasks"]) {
  if (item.task_id_1 !== null) {
    const task = tasks.find((t) => t.id === item.task_id_1);
    return task?.name ?? item.part_description ?? `Task ${item.task_id_1}`;
  }
  if (item.task_id_2 !== null) {
    const task = userTasks.find((t) => t.id === item.task_id_2);
    return task?.goal ?? item.part_description ?? `Recurring ${item.task_id_2}`;
  }
  return item.part_description || "Blocked";
}

/** One entry per quarter hour of every visible day. */
export function slats(first: Date, days: number, instances: Instance[], now: Date): SlatKind[] {
  const kinds: SlatKind[] = [];
  const spans = instances.map((item) => ({
    kind: kindOf(item),
    from: Date.parse(item.planned_start),
    to: Date.parse(item.planned_end),
  }));
  for (let d = 0; d < days; d++) {
    const day = addDays(first, d);
    for (let s = 0; s < SLOTS_PER_DAY; s++) {
      const from = atMinute(day, s * SLOT_MINUTES).getTime();
      const to = from + SLOT_MINUTES * 60_000;
      if (now.getTime() >= from && now.getTime() < to) kinds.push("now");
      else {
        const hit = spans.find((span) => span.from < to && span.to > from);
        kinds.push(hit ? hit.kind : to <= now.getTime() ? "past" : "free");
      }
    }
  }
  return kinds;
}

export interface Placed {
  item: Instance;
  day: number;
  /** Minutes from midnight. */
  top: number;
  bottom: number;
  lane: number;
  lanes: number;
}

/** Cuts items at midnight and puts overlapping ones side by side. */
export function place(first: Date, days: number, instances: Instance[]): Placed[] {
  const placed: Placed[] = [];
  for (let d = 0; d < days; d++) {
    const dayStart = startOfDay(addDays(first, d));
    const dayEnd = startOfDay(addDays(first, d + 1));
    const today = instances
      .map((item) => ({
        item,
        from: new Date(item.planned_start),
        to: new Date(item.planned_end),
      }))
      .filter(({ from, to }) => from < dayEnd && to > dayStart)
      .sort((a, b) => a.from.getTime() - b.from.getTime());

    let group: Placed[] = [];
    let laneEnds: number[] = [];
    const flush = () => {
      group.forEach((entry) => (entry.lanes = laneEnds.length));
      group = [];
      laneEnds = [];
    };
    for (const { item, from, to } of today) {
      const top = from <= dayStart ? 0 : from.getHours() * 60 + from.getMinutes();
      const bottom = to >= dayEnd ? 1440 : to.getHours() * 60 + to.getMinutes();
      if (laneEnds.length && laneEnds.every((end) => end <= top)) flush();
      let lane = laneEnds.findIndex((end) => end <= top);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = bottom;
      const entry = { item, day: d, top, bottom, lane, lanes: 1 };
      group.push(entry);
      placed.push(entry);
    }
    flush();
  }
  return placed;
}
