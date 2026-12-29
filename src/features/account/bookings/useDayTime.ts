"use client";

import { useLocale } from "next-intl";
import { dayOf, formatTime, formatWeekday, leftToRight } from "@/i18n/format";

/** The weekday and start of a booking, as a question about it names them. */
export function useDayTime(utcOffsetMinutes: number | null) {
  const locale = useLocale();
  const clock = { utcOffsetMinutes };
  return (startsAt: string) => ({
    day: formatWeekday(dayOf(new Date(startsAt), clock), locale),
    time: leftToRight(formatTime(new Date(startsAt), clock)),
  });
}
