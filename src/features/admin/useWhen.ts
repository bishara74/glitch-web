"use client";

import { useLocale, useTranslations } from "next-intl";
import { dayOf, formatDate, formatTime, formatTimeRange, nearDay } from "@/i18n/format";

/** "اليوم · 18:00–20:00" in the center's clock, safe inside an Arabic sentence. */
export function useWhen(now: Date, utcOffsetMinutes: number | null) {
  const locale = useLocale();
  const days = useTranslations("days");
  const clock = { utcOffsetMinutes };
  const day = (moment: Date) => {
    const date = dayOf(moment, clock);
    const near = nearDay(date, now);
    return near ? days(near) : formatDate(date, locale);
  };
  return {
    day: (startsAt: string) => day(new Date(startsAt)),
    range: (startsAt: string, endsAt: string) =>
      formatTimeRange(new Date(startsAt), new Date(endsAt), clock),
    /** 14:05, with the day in front when it wasn't today. */
    moment: (at: string) => {
      const moment = new Date(at);
      const time = formatTime(moment, clock);
      return dayOf(moment, clock) === dayOf(now, clock) ? time : `${day(moment)} ${time}`;
    },
  };
}
