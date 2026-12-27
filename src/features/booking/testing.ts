import type { MapSnapshot } from "@/features/map/snapshot";
import { prices } from "@/server/map/prices";

/* The data the booking screen's tests run on: open from noon to two, nothing live. */

export function snapshot(busy: MapSnapshot["busy"]): MapSnapshot {
  return {
    readAt: "2026-11-19T20:00:00.000Z",
    liveAt: null,
    live: {},
    busy,
    closedStations: [],
    prices,
    rules: {
      minMinutes: 60,
      maxMinutes: 360,
      stepMinutes: 60,
      raceMinMinutes: 30,
      raceMaxMinutes: 180,
      raceStepMinutes: 30,
      horizonDays: 7,
      leadMinutes: 10,
      walkinBufferMinutes: 60,
      maxStations: 10,
      bookingEnabled: true,
    },
    schedule: {
      hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        opens: "12:00",
        closes: "02:00",
        closed: false,
      })),
      closures: [],
      utcOffsetMinutes: null,
    },
  };
}

/** A clock time of the night of Thursday 19 November in Bethlehem. */
export const night = (time: string, day = 19) => new Date(`2026-11-${day}T${time}:00+02:00`);
