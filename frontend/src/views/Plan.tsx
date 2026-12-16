import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { createBlock, moveInstance, notify, useStore } from "../lib/store";
import {
  addDays,
  atMinute,
  clock,
  duration,
  minutesIntoDay,
  sameDay,
  shortDate,
  SLOT_MINUTES,
  startOfDay,
} from "../lib/time";
import type { Instance } from "../lib/types";
import { kindOf, nameOf, place, slats, type Placed } from "../lib/week";
import { DrumCanvas } from "../scene/DrumCanvas";
import type { Drum } from "../scene/drum";
import { Inspector } from "./Inspector";

const HOUR_PX = 56;
const MINUTE_PX = HOUR_PX / 60;
const DRAG_THRESHOLD = 5;

/** What a drag would do if released now. */
interface Ghost {
  id: number | null;
  day: number;
  top: number;
  bottom: number;
}

const snap = (minute: number) => Math.round(minute / SLOT_MINUTES) * SLOT_MINUTES;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export const isMovable = (item: Instance) =>
  !item.locked && item.status !== "in_progress" && item.status !== "completed";

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Fewer, wider days on small screens. The drum always has one ring per column. */
function useDayCount() {
  const read = () => (innerWidth < 620 ? 2 : innerWidth < 1000 ? 4 : 7);
  const [days, setDays] = useState(read);
  useEffect(() => {
    const update = () => setDays(read());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return days;
}

export function Plan() {
  const instances = useStore((s) => s.instances);
  const tasks = useStore((s) => s.tasks);
  const userTasks = useStore((s) => s.userTasks);
  const now = useNow();
  const days = useDayCount();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const columns = useRef<HTMLDivElement>(null);
  const drum = useRef<Drum | null>(null);

  const today = startOfDay(now).getTime();
  const first = useMemo(() => addDays(new Date(today), offset), [today, offset]);
  const placed = useMemo(() => place(first, days, instances), [first, days, instances]);
  const kinds = useMemo(() => slats(first, days, instances, now), [first, days, instances, now]);
  const dates = useMemo(
    () => Array.from({ length: days }, (_, index) => addDays(first, index)),
    [first, days],
  );
  const item = instances.find((i) => i.id === selected) ?? null;

  // The hour in the middle of the sheet is the hour at the front of the drum.
  const turnDrum = useCallback(() => {
    const el = scroller.current;
    if (el) drum.current?.setFocus((el.scrollTop + el.clientHeight / 2) / (HOUR_PX / 4));
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current!;
    el.scrollTop = minutesIntoDay(new Date()) * MINUTE_PX - el.clientHeight / 2;
  }, []);

  const pointAt = (event: { clientX: number; clientY: number }) => {
    const box = columns.current!.getBoundingClientRect();
    return {
      day: clamp(Math.floor(((event.clientX - box.left) / box.width) * days), 0, days - 1),
      minute: clamp((event.clientY - box.top) / MINUTE_PX, 0, 1440),
    };
  };

  /** Shared by both drags: capture the pointer, report each move, finish or cancel once. */
  const track = (
    event: ReactPointerEvent<HTMLElement>,
    onMove: (event: PointerEvent) => Ghost | null,
    onDrop: (ghost: Ghost | null) => void,
  ) => {
    const target = event.currentTarget;
    const { pointerId, clientX, clientY } = event;
    let current: Ghost | null = null;
    let dragging = false;
    target.setPointerCapture(pointerId);

    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      dragging ||= Math.hypot(e.clientX - clientX, e.clientY - clientY) > DRAG_THRESHOLD;
      if (dragging) setGhost((current = onMove(e)));
    };
    const finish = (drop: boolean) => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", escape);
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
      setGhost(null);
      if (drop) onDrop(current);
    };
    const up = (e: PointerEvent) => e.pointerId === pointerId && finish(true);
    const cancel = (e: PointerEvent) => e.pointerId === pointerId && finish(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && finish(false);
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", escape);
  };

  const dragItem = (event: ReactPointerEvent<HTMLElement>, entry: Placed) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    // Touch scrolls the sheet. Moving by touch goes through the side panel.
    if (event.pointerType === "touch" || !isMovable(entry.item)) return;
    const start = new Date(entry.item.planned_start);
    const length = (Date.parse(entry.item.planned_end) - start.getTime()) / 60_000;
    const grabbed = pointAt(event).minute - entry.top;

    track(
      event,
      (e) => {
        const point = pointAt(e);
        const top = clamp(snap(point.minute - grabbed), 0, 1440 - SLOT_MINUTES);
        return { id: entry.item.id, day: point.day, top, bottom: top + length };
      },
      (drop) => {
        if (!drop) return;
        const to = atMinute(dates[drop.day], drop.top);
        if (to.getTime() === start.getTime()) return;
        const end = to.getTime() + length * 60_000;
        const hit = instances.find(
          (other) =>
            other.id !== entry.item.id &&
            !isMovable(other) &&
            Date.parse(other.planned_start) < end &&
            Date.parse(other.planned_end) > to.getTime(),
        );
        if (hit) notify("warn", `${nameOf(hit, tasks, userTasks)} is locked there.`);
        else void moveInstance(entry.item, to);
      },
    );
  };

  const dragEmpty = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    setSelected(null);
    const from = pointAt(event);
    track(
      event,
      (e) => {
        const to = pointAt(e).minute;
        const top = Math.floor(Math.min(from.minute, to) / SLOT_MINUTES) * SLOT_MINUTES;
        const bottom = Math.ceil(Math.max(from.minute, to) / SLOT_MINUTES) * SLOT_MINUTES;
        return { id: null, day: from.day, top, bottom };
      },
      (drop) => {
        if (!drop) return;
        void createBlock(
          atMinute(dates[drop.day], drop.top),
          atMinute(dates[drop.day], drop.bottom),
        );
      },
    );
  };

  const range = `${shortDate(dates[0])} to ${shortDate(dates[days - 1])}`;

  return (
    <div className="plan">
      <section className="week" aria-label="Week">
        <div className="week-head">
          <h1>{range}</h1>
          <div className="week-nav">
            <button
              type="button"
              className="icon"
              aria-label="Earlier"
              onClick={() => setOffset(offset - days)}
            >
              <ChevronLeft />
            </button>
            <button
              type="button"
              className="button"
              disabled={offset === 0}
              onClick={() => setOffset(0)}
            >
              Today
            </button>
            <button
              type="button"
              className="icon"
              aria-label="Later"
              onClick={() => setOffset(offset + days)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>

        <div className="drum-row">
          <DrumCanvas
            view="sheet"
            rings={days}
            kinds={kinds}
            className="drum-sheet"
            onReady={(scene) => {
              drum.current = scene;
              turnDrum();
            }}
          />
        </div>

        <div className="day-names" style={{ "--days": days } as CSSProperties}>
          {dates.map((date) => (
            <div key={date.toISOString()} data-today={sameDay(date, now) || undefined}>
              <span>{date.toLocaleDateString([], { weekday: "short" })}</span>
              <b>{date.getDate()}</b>
            </div>
          ))}
        </div>

        <div className="sheet" ref={scroller} onScroll={turnDrum}>
          <div className="sheet-inner" style={{ height: HOUR_PX * 24 }}>
            <div className="hours" aria-hidden="true">
              {Array.from({ length: 23 }, (_, i) => (
                <span key={i} style={{ top: (i + 1) * HOUR_PX }}>
                  {String(i + 1).padStart(2, "0")}
                </span>
              ))}
            </div>
            <div
              className="columns"
              ref={columns}
              onPointerDown={dragEmpty}
              style={{ "--days": days, "--hour": `${HOUR_PX}px` } as CSSProperties}
            >
              {dates.map((date, day) => (
                <div
                  key={date.toISOString()}
                  className="column"
                  data-past={date.getTime() < today || undefined}
                >
                  {placed
                    .filter((entry) => entry.day === day)
                    .map((entry) => (
                      <Item
                        key={entry.item.id}
                        entry={entry}
                        name={nameOf(entry.item, tasks, userTasks)}
                        selected={entry.item.id === selected}
                        lifted={ghost?.id === entry.item.id}
                        onPointerDown={(event) => dragItem(event, entry)}
                        onSelect={() => setSelected(entry.item.id)}
                      />
                    ))}
                  {sameDay(date, now) && (
                    <div
                      className="now"
                      data-early={minutesIntoDay(now) < 25 || undefined}
                      style={{ top: minutesIntoDay(now) * MINUTE_PX }}
                    >
                      <span>{clock(now)}</span>
                    </div>
                  )}
                  {ghost?.day === day && (
                    <div
                      className="ghost"
                      style={{
                        top: ghost.top * MINUTE_PX,
                        height: (ghost.bottom - ghost.top) * MINUTE_PX,
                      }}
                    >
                      {clock(atMinute(date, ghost.top))} to {clock(atMinute(date, ghost.bottom))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <Inspector item={item} onSelect={setSelected} />
    </div>
  );
}

function Item({
  entry,
  name,
  selected,
  lifted,
  onPointerDown,
  onSelect,
}: {
  entry: Placed;
  name: string;
  selected: boolean;
  lifted: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onSelect: () => void;
}) {
  const { item, top, bottom, lane, lanes } = entry;
  const from = new Date(item.planned_start);
  const to = new Date(item.planned_end);
  const minutes = (to.getTime() - from.getTime()) / 60_000;
  return (
    <button
      type="button"
      className="item"
      data-kind={kindOf(item)}
      data-status={item.status}
      data-movable={isMovable(item) || undefined}
      data-short={bottom - top < 40 || undefined}
      data-lifted={lifted || undefined}
      aria-pressed={selected}
      aria-label={`${name}, ${shortDate(from)}, ${clock(from)} to ${clock(to)}${item.locked ? ", locked" : ""}`}
      style={{
        top: top * MINUTE_PX,
        height: Math.max(14, (bottom - top) * MINUTE_PX),
        left: `${(lane / lanes) * 100}%`,
        width: `${100 / lanes}%`,
      }}
      onPointerDown={onPointerDown}
      onClick={onSelect}
    >
      <b>{name}</b>
      <span>
        {clock(from)}, {duration(minutes)}
      </span>
      {item.locked && <Lock aria-hidden="true" />}
    </button>
  );
}
