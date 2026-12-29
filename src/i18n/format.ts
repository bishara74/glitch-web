import { addDays, clockTime, dayOf, utcNoon, type Clock, type Day } from "@/lib/time";
import type { Locale } from "./locales";

export { addDays, dayOf, timeZone, type Day } from "@/lib/time";

// Levantine month names, and Western digits whatever the browser prefers.
const tags: Record<Locale, string> = { ar: "ar-PS-u-nu-latn", en: "en-GB-u-nu-latn" };

/** A Day has no hour, so it is formatted in UTC. */
function inWords(day: Day, locale: Locale, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(tags[locale], { ...options, timeZone: "UTC" }).format(
    utcNoon(day),
  );
}

/** 20:00. Pass the center's schedule where there is one, so an offset an owner forces counts. */
export function formatTime(moment: Date, clock?: Clock): string {
  return clockTime(moment, clock);
}

/**
 * Keeps a piece in left-to-right order inside an Arabic sentence, with invisible characters that
 * also work where <bdi> cannot go: an aria-label, a page title, a message.
 */
export function leftToRight(text: string): string {
  return `\u2066${text}\u2069`;
}

/** 20:00–22:00, safe inside an Arabic sentence. */
export function formatTimeRange(start: Date, end: Date, clock?: Clock): string {
  return leftToRight(`${formatTime(start, clock)}–${formatTime(end, clock)}`);
}

/** 19 تشرين الثاني · 19 November */
export function formatDayMonth(day: Day, locale: Locale): string {
  return inWords(day, locale, { day: "numeric", month: "long" });
}

/** الخميس · Thursday */
export function formatWeekday(day: Day, locale: Locale): string {
  return inWords(day, locale, { weekday: "long" });
}

/** الخميس 19 تشرين الثاني · Thursday 19 November */
export function formatDate(day: Day, locale: Locale): string {
  // Joined here, because Intl puts a comma after the Arabic weekday and the design has none.
  return `${inWords(day, locale, { weekday: "long" })} ${formatDayMonth(day, locale)}`;
}

/** Which word the day has, if any: a key of "days" in the message files. */
export function nearDay(day: Day, now: Date): "today" | "tomorrow" | null {
  const today = dayOf(now);
  if (day === today) return "today";
  return day === addDays(today, 1) ? "tomorrow" : null;
}

interface DayNameOptions {
  now: Date;
  locale: Locale;
  /** The translations of "days". */
  t: (key: "today" | "tomorrow") => string;
}

/** اليوم، بكرا، السبت · Today, Tomorrow, Sat */
export function formatDayName(day: Day, { now, locale, t }: DayNameOptions): string {
  const near = nearDay(day, now);
  return near ? t(near) : inWords(day, locale, { weekday: locale === "ar" ? "long" : "short" });
}

/** For the date button: the name alone for near days, otherwise الأحد 22 · Sun 22 */
export function formatDayButton(day: Day, options: DayNameOptions): string {
  const name = formatDayName(day, options);
  return nearDay(day, options.now) ? name : `${name} ${utcNoon(day).getUTCDate()}`;
}

/** 1,200 in both languages. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US-u-nu-latn").format(value);
}

/** 50 ₪ · ₪50, and 12.50 when there are agorot. The space never breaks. */
export function formatMoney(shekels: number, locale: Locale): string {
  const amount = new Intl.NumberFormat("en-US-u-nu-latn", {
    minimumFractionDigits: Number.isInteger(shekels) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(shekels);
  return locale === "ar" ? `${amount}\u00a0₪` : `₪${amount}`;
}

/** 07 for PC 7. PS5 stations keep their name: P6. */
export function formatStation(station: number | string): string {
  return typeof station === "number" ? String(station).padStart(2, "0") : station;
}

/**
 * Values for the messages in "counts": `t("counts.stations", countOf(3))`. The digits come ready
 * made, because `#` in a message takes the digits the browser prefers, which can be ٣.
 */
export function countOf(count: number): { count: number; digits: string } {
  return { count, digits: formatNumber(count) };
}
