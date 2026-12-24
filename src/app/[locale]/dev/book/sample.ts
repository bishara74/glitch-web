import { z } from "zod";
import { stations } from "@/features/map/geometry";
import { sampleStates, sampleToday } from "@/features/map/sampleStates";
import type { MapSnapshot } from "@/features/map/snapshot";
import { addDays } from "@/i18n/format";
import { prices } from "@/server/map/prices";

/*
 * The data of the approved pictures (docs/design/README.md) as the database would give it, with the
 * clock at their moment: Thursday 19 November, a quarter to eight, so the next start is 20:00.
 */

export const sampleNow = new Date(`${sampleToday}T19:45:00+02:00`);

/** Other days open at 20:00 here, so that their pictures show the same hours as today's. */
const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  opens: weekday === 4 ? "12:00" : "20:00",
  closes: "02:00",
  closed: false,
}));

const isoOf = (time: string) => new Date(time).toISOString();

export const sampleOptions = z.object({
  /** 1: online booking switched off. */
  off: z.literal("1").optional().catch(undefined),
  /** Minutes since the last sync, for the stale line. */
  stale: z.coerce.number().int().min(0).catch(0),
  /** Labels of stations to show as booked too, separated by commas. */
  booked: z.string().catch(""),
});

export function sampleSnapshot({ off, booked }: z.infer<typeof sampleOptions>): MapSnapshot {
  const busy: MapSnapshot["busy"] = [];
  const live: MapSnapshot["live"] = {};
  for (let day = 0; day < 7; day++) {
    const more = day === 0 ? booked.split(",") : [];
    const states = sampleStates(day, { booked: more, playing: [] });
    for (const { id } of stations) {
      const state = states[id];
      if (state.kind === "playing") {
        live[id] = { state: "playing", busyUntil: state.until && isoOf(state.until) };
      } else if (state.kind === "booked" && state.from && state.to) {
        const range = { from: isoOf(state.from), to: isoOf(state.to) };
        busy.push({ id: `${addDays(sampleToday, day)} ${id}`, stationId: id, ...range });
      }
    }
  }
  return {
    readAt: sampleNow.toISOString(),
    liveAt: sampleNow.toISOString(),
    live,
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
      bookingEnabled: !off,
    },
    schedule: { hours, closures: [], utcOffsetMinutes: null },
  };
}
