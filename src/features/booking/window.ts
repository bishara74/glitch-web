import { businessDay, clockTime, type Day } from "@/lib/time";
import {
  bookableDays,
  defaultWindow,
  longestFrom,
  startTimes,
  type BookingWindow,
  type SlotContext,
} from "./slots";

/*
 * The day, start and length in the address (`day=2026-11-20&at=20:00&len=120`) and the window the
 * map answers for (docs/BUILD-PLAN.md 5.2). Anything unreadable or out of reach counts as not given.
 */

const minute = 60_000;

/** The days of the list, today's first. */
export function listedDays(context: SlotContext): Day[] {
  const days = bookableDays(context);
  return days.length > 0 ? days : [businessDay(context.now, context.schedule)];
}

export function readDay(value: string | null, days: readonly Day[]): Day {
  return days.find((day) => day === value) ?? days[0] ?? (value as Day);
}

export interface ReferenceWindow {
  /** Null when that day has nothing left to book. */
  window: BookingWindow | null;
  /** The window is not the one the day button alone would tell: the summary then says when it is. */
  isCustom: boolean;
}

function lengthFrom(value: string | null, start: Date, day: Day, context: SlotContext) {
  const { minMinutes, stepMinutes } = context.rules;
  const length = Number(value);
  const fits =
    value !== null &&
    Number.isInteger(length) &&
    length >= minMinutes &&
    length <= longestFrom(start, day, context) &&
    (length - minMinutes) % stepMinutes === 0;
  return fits ? length : null;
}

export function referenceWindow(
  day: Day,
  context: SlotContext,
  at: string | null,
  len: string | null,
): ReferenceWindow {
  const open = startTimes(day, context).filter((each) => each.open);
  const asked = open.find(({ start }) => clockTime(start, context.schedule) === at);
  const first = asked ?? open[0];
  if (!first) {
    // Late in the night today has no start left: the map moves on to the next one there is.
    const isToday = day === listedDays(context)[0];
    return { window: isToday ? defaultWindow(context) : null, isCustom: isToday };
  }
  const length = lengthFrom(len, first.start, day, context);
  const end = new Date(first.start.getTime() + (length ?? context.rules.minMinutes) * minute);
  return { window: { start: first.start, end }, isCustom: Boolean(asked) || length !== null };
}

/** The query of `search` with the day replaced and the selection cleared, "?" included. */
export function writeDay(search: string, day: Day, today: Day): string {
  const query = new URLSearchParams(search);
  if (day === today) query.delete("day");
  else query.set("day", day);
  query.delete("s");
  return asSearch(query);
}

/** The query of `search` with the start and the length replaced, "?" included. */
export function writeTime(search: string, at: string, minutes: number): string {
  const query = new URLSearchParams(search);
  query.set("at", at);
  query.set("len", String(minutes));
  return asSearch(query);
}

/** Commas and colons may stand as they are in a query, and read better: at=20:00. */
function asSearch(query: URLSearchParams): string {
  const text = query.toString().replaceAll("%2C", ",").replaceAll("%3A", ":");
  return text && `?${text}`;
}
