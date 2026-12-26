"use client";

import { useTranslations } from "next-intl";
import type { Ref } from "react";
import { clockTime, type Clock } from "@/lib/time";
import { Chip } from "@/ui/Chip";
import { Stepper } from "@/ui/Stepper";
import type { BookingWindow } from "./slots";
import type { TimeChoices } from "./times";
import { useDuration } from "./useDuration";

interface AsideTimeProps {
  times: TimeChoices;
  window: BookingWindow;
  /** The center's clock, as the owner may have set it. */
  clock: Clock;
  /** The start times, for whoever sends the keyboard to them. */
  startsRef?: Ref<HTMLFieldSetElement>;
  onTime: (at: string, minutes: number) => void;
}

/** When the booking starts and how long it lasts. */
export function AsideTime({ times, window, clock, startsRef, onTime }: AsideTimeProps) {
  const t = useTranslations("details");
  const duration = useDuration();
  const { length, starts, isAllTaken } = times;
  const time = (moment: Date) => clockTime(moment, clock);

  return (
    <>
      <fieldset ref={startsRef} className="min-w-0">
        <legend className="type-text-strong mb-2.5">{t("startsAt")}</legend>
        {/* Four to a row, fewer when larger text no longer fits. */}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(max(3.5rem,calc((100%-24px)/4)),1fr))] gap-2">
          {starts.map(({ start, isOff, minutes }) => (
            <Chip
              // By the clock's words: focus stays on 21:00 when the page moves to the next day.
              key={time(start)}
              pressed={!isOff && start.getTime() === window.start.getTime()}
              taken={isOff}
              aria-label={isOff ? t("timeTaken", { time: time(start) }) : undefined}
              onClick={() => onTime(time(start), minutes)}
            >
              {time(start)}
            </Chip>
          ))}
        </div>
        {isAllTaken && <p className="type-note-strong pt-2.5">{t("noFreeTime")}</p>}
      </fieldset>
      {/* As wide as its words, so that the panel widens for them as in the design. */}
      <div className="flex w-max max-w-full min-w-full flex-wrap items-center justify-between gap-3">
        <div>
          <p className="type-text-strong">{t("howLong")}</p>
          <p className="type-helper whitespace-nowrap text-ink-muted lg:type-detail">
            {t("fromTo", { start: time(window.start), end: time(window.end) })}
          </p>
        </div>
        <Stepper
          label={t("howLong")}
          value={length}
          valueText={duration(length)}
          min={times.min}
          max={times.max}
          step={times.step}
          lessLabel={t("less")}
          moreLabel={t("more")}
          plainAtMin
          onChange={(minutes) => onTime(time(window.start), minutes)}
        />
      </div>
    </>
  );
}
