import { stations, type StationId } from "@/features/map/geometry";
import { isLit, zoneOf, type MapFilter } from "@/features/map/looks";
import type { MapSnapshot } from "@/features/map/snapshot";
import type { Day } from "@/lib/time";
import { stationStates } from "./availability";
import { rulesFor } from "./rules";
import { longestFrom, startTimes, type BookingWindow, type SlotContext } from "./slots";

/*
 * Which starts and lengths can be picked (docs/BUILD-PLAN.md 5.2). Pure, for the desktop panel
 * and the phone's booking sheet: both show what `timeChoices` says.
 */

const minute = 60_000;

/**
 * The stations a time is judged by. With a selection, every one of them must be free. With none
 * yet, one free station of the lit zones is enough: the time is only "full" when all are taken.
 * The racing seat has its own starts and lengths, so it speaks only for the Racing filter.
 */
export interface Judged {
  ids: readonly StationId[];
  need: "every" | "one";
}

export function judged(picks: readonly StationId[], filter: MapFilter): Judged {
  if (picks.length > 0) return { ids: picks, need: "every" };
  const isFiltered = filter.device !== null || filter.tier !== null;
  const isRacing = filter.device === "race";
  const lit = stations.filter((station) => {
    const zone = zoneOf(station);
    return (zone.device === "race") === isRacing && (!isFiltered || isLit(zone, filter));
  });
  return { ids: lit.map(({ id }) => id), need: "one" };
}

export interface Question {
  snapshot: MapSnapshot;
  now: Date;
  day: Day;
  device: "pc" | "ps5" | "race";
  stations: Judged;
}

const contextOf = ({ snapshot, now, device }: Question): SlotContext => ({
  now,
  schedule: snapshot.schedule,
  rules: rulesFor(snapshot.rules, device),
});

function isFree(question: Question, window: BookingWindow): boolean {
  const { ids, need } = question.stations;
  const states = stationStates(question.snapshot, window, question.now);
  const free = (id: StationId) => states[id].kind === "free";
  return need === "every" ? ids.every(free) : ids.some(free);
}

const windowOf = (start: Date, minutes: number): BookingWindow => ({
  start,
  end: new Date(start.getTime() + minutes * minute),
});

export interface StartChoice {
  start: Date;
  /** Struck through: taken, past, or with no room left before closing. */
  isOff: boolean;
}

/**
 * Every start of the day, judged for `length` minutes. A start close to closing time is judged for
 * what still fits, and picking it shortens the booking to that.
 */
export function startChoices(question: Question, length: number): StartChoice[] {
  const context = contextOf(question);
  return startTimes(question.day, context).map(({ start, open }) => {
    const fits = Math.min(length, longestFrom(start, question.day, context));
    return { start, isOff: !open || fits === 0 || !isFree(question, windowOf(start, fits)) };
  });
}

/** The length, in minutes, that picking this start gives. */
export function lengthAt(question: Question, start: Date, length: number): number {
  return Math.min(length, longestFrom(start, question.day, contextOf(question)));
}

/**
 * Where "+" stops: closing time, the longest booking, or the next booked range. 0 when not even the
 * shortest booking is free from this start.
 */
export function longestFree(question: Question, start: Date): number {
  const context = contextOf(question);
  const { minMinutes, stepMinutes } = context.rules;
  const last = longestFrom(start, question.day, context);
  let longest = 0;
  for (let length = minMinutes; length <= last && stepMinutes > 0; length += stepMinutes) {
    if (!isFree(question, windowOf(start, length))) break;
    longest = length;
  }
  return longest;
}

export interface TimeChoices {
  /** The window's length, in minutes. */
  length: number;
  /** `minutes` is the length that picking the start gives. */
  starts: (StartChoice & { minutes: number })[];
  /** The shortest booking and the step between two lengths, for this device. */
  min: number;
  step: number;
  /** Where "+" stops. Never under `min`, so that a taken start greys both buttons. */
  max: number;
  /** Every start is struck for the picked stations. */
  isAllTaken: boolean;
}

/** Everything the time controls show for this window. */
export function timeChoices(question: Question, window: BookingWindow): TimeChoices {
  const { minMinutes, stepMinutes } = contextOf(question).rules;
  const length = (window.end.getTime() - window.start.getTime()) / minute;
  const starts = startChoices(question, length).map((choice) => ({
    ...choice,
    minutes: lengthAt(question, choice.start, length),
  }));
  return {
    length,
    starts,
    min: minMinutes,
    step: stepMinutes,
    max: Math.max(longestFree(question, window.start), minMinutes),
    isAllTaken: question.stations.need === "every" && starts.every(({ isOff }) => isOff),
  };
}
