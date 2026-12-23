import {
  addDays,
  businessDay,
  clockTime,
  openingPeriod,
  type Day,
  type Schedule,
} from "@/lib/time";
import type { BookingRules } from "./rules";

export type BookingWindow = { start: Date; end: Date };
export type SlotContext = { now: Date; schedule: Schedule; rules: BookingRules };

const minute = 60_000;

/** The days a customer can pick, today's business day first. A closed day stays, with no start times. */
export function bookableDays({ now, schedule, rules }: SlotContext): Day[] {
  const today = businessDay(now, schedule);
  return Array.from({ length: rules.horizonDays }, (_, count) => addDays(today, count));
}

/** Every start of that day's period, with whether it can still be picked by the clock alone. */
export function startTimes(day: Day, context: SlotContext): { start: Date; open: boolean }[] {
  const { now, schedule, rules } = context;
  const period = openingPeriod(day, schedule);
  if (!period) return [];

  const bookable = bookableDays(context).includes(day);
  const earliest = now.getTime() + rules.leadMinutes * minute;
  const latest = period.closes.getTime() - rules.minMinutes * minute;

  const starts: { start: Date; open: boolean }[] = [];
  for (let time = period.opens.getTime(); time <= latest; time += rules.stepMinutes * minute) {
    const start = new Date(time);
    // In autumn an hour comes twice, and only its first coming is offered. A time the clock already
    // showed an hour ago would leave the customer and the counter guessing which one was booked.
    const anHourAgo = new Date(time - 60 * minute);
    if (clockTime(start, schedule) === clockTime(anHourAgo, schedule)) continue;
    starts.push({ start, open: bookable && time >= earliest });
  }
  return starts;
}

/** The next slot plus the shortest length. Null when nothing is left in the bookable days. */
export function defaultWindow(context: SlotContext): BookingWindow | null {
  for (const day of bookableDays(context)) {
    const next = startTimes(day, context).find(({ open }) => open);
    if (next) {
      const end = new Date(next.start.getTime() + context.rules.minMinutes * minute);
      return { start: next.start, end };
    }
  }
  return null;
}

/**
 * The longest length, in minutes, that a start allows before closing and the rules' maximum. It is
 * always one the steps reach from the shortest length, and 0 when not even that one fits.
 */
export function longestFrom(start: Date, day: Day, { schedule, rules }: SlotContext): number {
  const period = openingPeriod(day, schedule);
  if (!period || start < period.opens) return 0;

  const untilClosing = (period.closes.getTime() - start.getTime()) / minute;
  const room = Math.min(untilClosing, rules.maxMinutes) - rules.minMinutes;
  if (room < 0) return 0;
  return rules.minMinutes + Math.floor(room / rules.stepMinutes) * rules.stepMinutes;
}
