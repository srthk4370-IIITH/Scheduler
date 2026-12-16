export const MINUTE = 60_000;
export const SLOT_MINUTES = 15;
export const SLOTS_PER_DAY = 96;

export function startOfDay(date: Date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
}

/** Calendar days, not 24 h steps, so daylight saving changes do not shift a column. */
export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function atMinute(day: Date, minute: number) {
  const date = startOfDay(day);
  date.setHours(0, minute, 0, 0);
  return date;
}

export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export const minutesIntoDay = (date: Date) => date.getHours() * 60 + date.getMinutes();

export const clock = (date: Date) =>
  date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

export const shortDate = (date: Date) =>
  date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });

export function duration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** ISO string to the value a datetime-local input wants, in local time. */
export function toInput(iso: string | null | undefined) {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * MINUTE).toISOString().slice(0, 16);
}

export const fromInput = (value: string) => (value ? new Date(value).toISOString() : null);
