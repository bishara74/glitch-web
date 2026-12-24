"use client";

import { useTranslations } from "next-intl";
import { clockTime } from "@/lib/time";
import { Chip } from "@/ui/Chip";
import { Stepper } from "@/ui/Stepper";
import { rulesFor } from "./rules";
import type { BookingWindow } from "./slots";
import { lengthAt, longestFree, startChoices, type Question } from "./times";
import { useDuration } from "./useDuration";

interface AsideTimeProps {
  question: Question;
  window: BookingWindow | null;
  onTime: (at: string, minutes: number) => void;
}

/** When the booking starts and how long it lasts. */
export function AsideTime({ question, window, onTime }: AsideTimeProps) {
  const t = useTranslations("details");
  const tBook = useTranslations("book");
  const duration = useDuration();
  const { snapshot, device, stations } = question;
  const { schedule } = snapshot;
  const rules = rulesFor(snapshot.rules, device);

  if (!window) return <p className="type-empty">{tBook("noTimes")}</p>;

  const length = (window.end.getTime() - window.start.getTime()) / 60_000;
  const choices = startChoices(question, length);
  const clock = (moment: Date) => clockTime(moment, schedule);
  const longest = longestFree(question, window.start);
  const isAllTaken = stations.need === "every" && choices.every(({ isOff }) => isOff);

  return (
    <>
      <fieldset className="min-w-0">
        <legend className="type-text-strong mb-2.5">{t("startsAt")}</legend>
        {/* Four to a row, fewer when larger text no longer fits. */}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(max(3.5rem,calc((100%-24px)/4)),1fr))] gap-2">
          {choices.map(({ start, isOff }) => (
            <Chip
              key={start.getTime()}
              pressed={!isOff && start.getTime() === window.start.getTime()}
              taken={isOff}
              aria-label={isOff ? t("timeTaken", { time: clock(start) }) : undefined}
              onClick={() => onTime(clock(start), lengthAt(question, start, length))}
            >
              {clock(start)}
            </Chip>
          ))}
        </div>
        {isAllTaken && <p className="type-note-strong pt-2.5">{t("noFreeTime")}</p>}
      </fieldset>
      {/* As wide as its words, so that the panel widens for them as in the design. */}
      <div className="flex w-max max-w-full min-w-full flex-wrap items-center justify-between gap-3">
        <div>
          <p className="type-text-strong">{t("howLong")}</p>
          <p className="type-detail whitespace-nowrap text-ink-muted">
            {t("fromTo", { start: clock(window.start), end: clock(window.end) })}
          </p>
        </div>
        <Stepper
          label={t("howLong")}
          value={length}
          valueText={duration(length)}
          min={rules.minMinutes}
          max={Math.max(longest, rules.minMinutes)}
          step={rules.stepMinutes}
          lessLabel={t("less")}
          moreLabel={t("more")}
          plainAtMin
          onChange={(minutes) => onTime(clock(window.start), minutes)}
        />
      </div>
    </>
  );
}
