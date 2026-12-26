/**
 * The center's clock, and the only file that does date maths. It runs in the browser and on the
 * server, reads no clock of its own and imports nothing.
 */

/** The reader's own time zone never matters. */
export const timeZone = "Asia/Hebron";

/** A calendar day in Bethlehem, as YYYY-MM-DD. */
export type Day = `${number}-${number}-${number}`;

/**
 * A row of `opening_hours`: weekday 0 is Sunday, times are "12:00" or "12:00:00". When `closes` is
 * not later than `opens`, it is a time on the next day.
 */
export type OpeningHours = { weekday: number; opens: string; closes: string; closed: boolean };

/** `utcOffsetMinutes` replaces the time zone data for every date. `null` is the normal case. */
export type Schedule = { hours: OpeningHours[]; closures: Day[]; utcOffsetMinutes: number | null };

/** The part of a schedule that decides what the clock on the wall says. */
export type Clock = Pick<Schedule, "utcOffsetMinutes">;

const minute = 60_000;
const dayLength = 24 * 60 * minute;
const zoneData: Clock = { utcOffsetMinutes: null };

const wallParts = new Intl.DateTimeFormat("en-US-u-nu-latn", {
  timeZone,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

/** How far Bethlehem's clock is ahead of UTC at a moment, in milliseconds. */
function offsetAt(time: number, { utcOffsetMinutes }: Clock): number {
  if (utcOffsetMinutes !== null) return utcOffsetMinutes * minute;
  const parts = Object.fromEntries(
    wallParts.formatToParts(time).map(({ type, value }) => [type, Number(value)]),
  );
  const { year = 0, month = 1, day: date = 1, hour = 0, minute: minutes = 0, second = 0 } = parts;
  const wall = Date.UTC(year, month - 1, date, hour, minutes, second);
  return wall - Math.floor(time / 1000) * 1000;
}

/** The clock on the wall as text, "2026-11-19T20:00:00.000Z". The Z means nothing here. */
function onTheWall(moment: Date, clock: Clock): string {
  return new Date(moment.getTime() + offsetAt(moment.getTime(), clock)).toISOString();
}

/** The day it is in Bethlehem at this moment. For what a customer picks, use `businessDay`. */
export function dayOf(moment: Date, clock: Clock = zoneData): Day {
  return onTheWall(moment, clock).slice(0, 10) as Day;
}

/** 20:00 */
export function clockTime(moment: Date, clock: Clock = zoneData): string {
  return onTheWall(moment, clock).slice(11, 16);
}

/** A live reading becomes stale two minutes after the last successful snapshot. */
export function liveIsStale(liveAt: string | null, now: Date, elapsedMs = 0): boolean {
  return liveAt === null || now.getTime() + elapsedMs - Date.parse(liveAt) > 2 * minute;
}

/** A day has no hour. Its noon in UTC stands for it, away from any clock change. */
export function utcNoon(day: Day): Date {
  const date = new Date(`${day}T12:00:00Z`);
  // JavaScript reads 30 February as 2 March, so the day has to come back unchanged.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day)
    throw new RangeError(`Not a day: ${day}`);
  return date;
}

/** Counts calendar days, so a day of 23 or 25 hours is still one day. */
export function addDays(day: Day, count: number): Day {
  const date = utcNoon(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10) as Day;
}

function minutesOf(time: string): number {
  const [, hours, minutes] = /^(\d\d):(\d\d)(?::\d\d)?$/.exec(time) ?? [];
  if (hours === undefined || minutes === undefined) throw new RangeError(`Not a time: ${time}`);
  return Number(hours) * 60 + Number(minutes);
}

/**
 * The moment the clock shows a time, counted in minutes from the start of the day; 1500 is 01:00 on
 * the next day. Of two equal times in autumn it is the first. A time that spring skips is read as
 * if the clock had not changed yet.
 */
function momentAt(day: Day, minutes: number, clock: Clock): Date {
  const wall = utcNoon(day).getTime() - dayLength / 2 + minutes * minute;
  const before = offsetAt(wall - dayLength, clock);
  const after = offsetAt(wall + dayLength, clock);
  const [early, late] = [wall - before, wall - after];
  const lateOnly = offsetAt(early, clock) !== before && offsetAt(late, clock) === after;
  return new Date(lateOnly ? late : early);
}

/** Midnight at the start of this day. */
export const startOfDay = (day: Day, clock: Clock = zoneData): Date => momentAt(day, 0, clock);

/** The opening period that belongs to this day's chip, or null when closed. It may end after midnight. */
export function openingPeriod(day: Day, schedule: Schedule): { opens: Date; closes: Date } | null {
  const weekday = utcNoon(day).getUTCDay();
  const hours = schedule.hours.find((row) => row.weekday === weekday);
  if (!hours || hours.closed || schedule.closures.includes(day)) return null;

  const opens = minutesOf(hours.opens);
  const closes = minutesOf(hours.closes);
  return {
    opens: momentAt(day, opens, schedule),
    closes: momentAt(day, closes > opens ? closes : closes + 24 * 60, schedule),
  };
}

function isWithin(moment: Date, day: Day, schedule: Schedule, marginMinutes: number): boolean {
  const period = openingPeriod(day, schedule);
  if (!period) return false;
  const margin = marginMinutes * minute;
  const time = moment.getTime();
  return time >= period.opens.getTime() - margin && time < period.closes.getTime() + margin;
}

/** The day chip a moment belongs to: 01:00 belongs to the evening before while that period is open. */
export function businessDay(moment: Date, schedule: Schedule): Day {
  const today = dayOf(moment, schedule);
  const yesterday = addDays(today, -1);
  return isWithin(moment, yesterday, schedule, 0) ? yesterday : today;
}

/** Whether the center is open. The margin counts as open too, before opening and after closing. */
export function isOpen(moment: Date, schedule: Schedule, marginMinutes = 0): boolean {
  const today = dayOf(moment, schedule);
  return [-1, 0, 1].some((step) => isWithin(moment, addDays(today, step), schedule, marginMinutes));
}
