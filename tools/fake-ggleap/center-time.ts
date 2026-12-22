/**
 * Bethlehem time for the fake. It is separate from the app's `src/lib/time.ts` on purpose:
 * a mistake there must not be hidden by the same mistake here.
 */
const parts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Hebron",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

function offsetAt(utc: number): number {
  const part = Object.fromEntries(
    parts.formatToParts(utc).map(({ type, value }) => [type, Number(value)]),
  );
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = part;
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(utc / 1000) * 1000;
}

/** "2026-12-23T18:00:00Z". No milliseconds, so comparing it as text to `toISOString()` fails. */
export const toUtcText = (utc: number) => new Date(utc).toISOString().replace(/\.\d+Z$/, "Z");

/** "2026-12-23T20:00:00" in Bethlehem. */
export const toLocalText = (utc: number) =>
  new Date(utc + offsetAt(utc)).toISOString().slice(0, 19);

export function fromLocalText(local: string): number {
  const asUtc = Date.parse(`${local}Z`);
  const guess = asUtc - offsetAt(asUtc);
  return asUtc - offsetAt(guess);
}

/** Midnight in Bethlehem, `days` after the date (YYYY-MM-DD). */
export function localMidnight(date: string, days = 0): number {
  const day = new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000);
  return fromLocalText(day.toISOString().slice(0, 19));
}
