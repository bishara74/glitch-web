"use client";

import { useLocale, useTranslations } from "next-intl";
import { dayOf, formatDate, formatTime, nearDay } from "@/i18n/format";

/** Days and times in the center's clock. Put a range inside <bdi>. */
export function useWhen(now: Date, utcOffsetMinutes: number | null) {
  const locale = useLocale();
  const days = useTranslations("days");
  const t = useTranslations("requestsPage");
  const clock = { utcOffsetMinutes };
  const day = (moment: Date) => {
    const date = dayOf(moment, clock);
    const near = nearDay(date, now);
    return near ? days(near) : formatDate(date, locale);
  };
  return {
    day: (startsAt: string) => day(new Date(startsAt)),
    /** "من 18:00 لـ 20:00" as on the booking sheet: a dash can be read backwards in Arabic. */
    range: (startsAt: string, endsAt: string) =>
      t("fromTo", {
        start: formatTime(new Date(startsAt), clock),
        end: formatTime(new Date(endsAt), clock),
      }),
    /** 14:05, with the day in front when it wasn't today. */
    moment: (at: string) => {
      const moment = new Date(at);
      const time = formatTime(moment, clock);
      return dayOf(moment, clock) === dayOf(now, clock) ? time : `${day(moment)} ${time}`;
    },
  };
}
