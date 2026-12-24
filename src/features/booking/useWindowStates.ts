"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { stations } from "@/features/map/geometry";
import type { MapSnapshot } from "@/features/map/snapshot";
import type { StationStates } from "@/features/map/stationState";
import type { Day } from "@/lib/time";
import { stationStates } from "./availability";
import { rulesFor } from "./rules";
import { listedDays, readDay, referenceWindow, unnamedDay, writeDay, writeTime } from "./window";

/** The racing seat is judged by its own window: it starts and is booked by the half hour. */
const raceSeat = "race-1";

const nothingToBook = Object.fromEntries(
  stations.map(({ id }) => [id, { kind: "booked", from: null, to: null }]),
) as StationStates;

/**
 * The day, its windows and how every station looks in them. `device` is the filter's: the racing
 * seat takes its last start later than the others, so its day can still be today.
 */
export function useWindowStates(snapshot: MapSnapshot, now: Date, device: "race" | "other") {
  const query = useSearchParams();
  const [dayParam, at, len] = [query.get("day"), query.get("at"), query.get("len")];

  const found = useMemo(() => {
    const context = { now, schedule: snapshot.schedule, rules: rulesFor(snapshot.rules, "pc") };
    const raceContext = { ...context, rules: rulesFor(snapshot.rules, "race") };
    const days = listedDays(context);
    const unnamed = unnamedDay(device === "race" ? raceContext : context);
    const day = readDay(dayParam, days, unnamed);
    const main = referenceWindow(day, context, at, len);
    const race = referenceWindow(day, raceContext, at, len);
    const statesIn = ({ window }: typeof main) =>
      window ? stationStates(snapshot, window, now) : nothingToBook;
    const states = { ...statesIn(main), [raceSeat]: statesIn(race)[raceSeat] };
    return { days, day, unnamed, main, race, states };
  }, [snapshot, now, device, dayParam, at, len]);

  const today = found.days[0];
  const { unnamed } = found;
  const pickDay = useCallback(
    (day: Day) => {
      const { pathname, search, hash } = window.location;
      const next = writeDay(search, day, today ?? day, unnamed);
      window.history.replaceState(null, "", `${pathname}${next}${hash}`);
    },
    [today, unnamed],
  );

  /** The start as the clock shows it, and the length in minutes. */
  const pickTime = useCallback((at: string, minutes: number) => {
    const { pathname, search, hash } = window.location;
    window.history.replaceState(null, "", `${pathname}${writeTime(search, at, minutes)}${hash}`);
  }, []);

  return { ...found, pickDay, pickTime };
}
