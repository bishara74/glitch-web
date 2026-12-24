import type { MapChange } from "./changes";
import type { StationId } from "./geometry";
import type { MapSnapshot } from "./snapshot";

/* For tests only: snapshots and changes, timed in seconds from one moment of the database. */

export const epoch = Date.parse("2026-11-19T18:00:00.000Z");
export const at = (seconds: number) => new Date(epoch + seconds * 1000).toISOString();

export function aSnapshot(over: Partial<MapSnapshot> = {}): MapSnapshot {
  const price = { ils: 8, unit: "person-hour" as const };
  return {
    readAt: at(0),
    liveAt: at(0),
    live: {},
    busy: [],
    closedStations: [],
    prices: {
      "pc-regular": price,
      "pc-vip-1": price,
      "pc-vip-2": price,
      "ps5-regular": price,
      "ps5-vip-1": price,
      "ps5-vip-2": price,
      racing: { ils: 10, unit: "seat-half-hour" },
    },
    rules: {
      minMinutes: 60,
      maxMinutes: 300,
      stepMinutes: 60,
      raceMinMinutes: 30,
      raceMaxMinutes: 180,
      raceStepMinutes: 30,
      horizonDays: 7,
      leadMinutes: 0,
      walkinBufferMinutes: 15,
      maxStations: 10,
      bookingEnabled: true,
    },
    // Open at `epoch`, which is 20:00 in Bethlehem.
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
    ...over,
  };
}

/** A uuid made from a short name, as the wire wants one. */
export const rangeId = (name: string) =>
  `00000000-0000-4000-8000-${Buffer.from(name).toString("hex").padStart(12, "0")}`;

export function aRange(name: string, stationId: StationId, from: number, to: number) {
  return { id: rangeId(name), stationId, from: at(from), to: at(to) };
}

type Live = NonNullable<MapSnapshot["live"][StationId]>;

export const aChange = {
  live: (seconds: number, stationId: StationId, live: Live | null): MapChange => ({
    table: "station_live",
    at: at(seconds),
    stationId,
    live,
  }),
  busy: (seconds: number, name: string, busy: MapSnapshot["busy"][number] | null): MapChange => ({
    table: "station_busy",
    at: at(seconds),
    id: rangeId(name),
    busy,
  }),
};
