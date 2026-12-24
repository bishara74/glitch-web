"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FocusEvent, type KeyboardEvent, useRef, useState } from "react";
import { formatDate, formatDayButton, formatDayMonth, formatDayName } from "@/i18n/format";
import { utcNoon, type Day } from "@/lib/time";

interface DayButtonProps {
  /** Today's first. */
  days: readonly Day[];
  day: Day;
  onPick: (day: Day) => void;
  /** map: over the foot of a phone's map. bar: after a desktop's filters, its list below. */
  variant?: "map" | "bar";
  className?: string;
}

/* One function for good: an inline one would take the focus back at every tick of the clock. */
const focusOnOpen = (option: HTMLElement | null) => option?.focus({ preventScroll: true });

const looks = {
  map: {
    list: "bottom-[calc(100%+4px)] w-55",
    pop: "pop",
    option: "type-option px-3",
    date: "type-tab",
    button: "type-day gap-2 px-3",
    today: "bg-night/92",
    icon: 16,
  },
  bar: {
    list: "top-[calc(100%+6px)] z-10 w-65",
    pop: "",
    option: "type-option-lg px-3.5",
    date: "type-detail",
    button: "type-choice-lg min-h-13 gap-2.5 px-4",
    today: "bg-surface-raised",
    icon: 18,
  },
};

/** The day the map shows, with a short list of seven days (OWNER-DECISIONS Q1). */
export function DayButton({ days, day, onPick, variant = "map", className = "" }: DayButtonProps) {
  const look = looks[variant];
  const t = useTranslations("book");
  const tDays = useTranslations("days");
  const locale = useLocale();
  const [isOpen, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const today = days[0] ?? day;
  const names = { now: utcNoon(today), locale, t: tDays };
  const isToday = day === today;
  const label = formatDayButton(day, names);

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const options = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=option]")];
    const at = options.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    options[(to + options.length) % options.length]?.focus();
  }

  /* Also from the button itself, which Tab reaches while the list is open. */
  function escape(event: KeyboardEvent<HTMLDivElement>) {
    if (isOpen && event.key === "Escape") close();
  }

  /* Tabbing away closes it. A click elsewhere is the scrim's: some browsers focus no button. */
  function leave(event: FocusEvent<HTMLDivElement>) {
    const to = event.relatedTarget;
    if (to && !event.currentTarget.contains(to)) setOpen(false);
  }

  return (
    <div className={`relative ${className}`} onBlur={leave} onKeyDown={escape}>
      {isOpen && (
        <>
          <div className="fixed inset-0" onClick={close} />
          <div className={`absolute end-0 ${look.list}`}>
            {/* The shadow is apart: under the floor buttons, while the list itself is over them. */}
            <div aria-hidden="true" className={`absolute inset-0 shadow-pop ${look.pop}`} />
            <div
              role="listbox"
              aria-label={t("day")}
              onKeyDown={move}
              className={`edge relative z-20 flex flex-col gap-0.5 bg-surface p-1 ${look.pop}`}
            >
              {days.map((each) => (
                <button
                  key={each}
                  type="button"
                  role="option"
                  aria-selected={each === day}
                  tabIndex={each === day ? 0 : -1}
                  ref={each === day ? focusOnOpen : undefined}
                  onClick={() => {
                    onPick(each);
                    close();
                  }}
                  className={`selectable group flex min-h-11 cursor-pointer items-center justify-between gap-3 text-start aria-selected:bg-white aria-selected:text-night ${look.option}`}
                >
                  <span>{formatDayName(each, names)}</span>
                  <span className={`text-ink-muted group-aria-selected:text-metal ${look.date}`}>
                    {formatDayMonth(each, locale)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      <button
        ref={button}
        type="button"
        data-day-button={variant}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`${label}, ${t("day")}: ${formatDate(day, locale)}`}
        onClick={() => setOpen(!isOpen)}
        className={`edge press relative flex min-h-11 cursor-pointer items-center whitespace-nowrap ${look.button} ${
          isToday ? `inset-ring inset-ring-line ${look.today}` : "bg-white text-night"
        }`}
      >
        <Glyph size={look.icon} stroke={2} path="M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4" />
        <span>{label}</span>
        <Glyph size={12} stroke={2.5} path={isOpen ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
      </button>
    </div>
  );
}

function Glyph({ size, stroke, path }: { size: number; stroke: number; path: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      aria-hidden="true"
      className="flex-none"
    >
      <path d={path} />
    </svg>
  );
}
