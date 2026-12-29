import { z } from "zod";
import { refusalReasons } from "@/server/booking/answers";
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

/*
 * The desktop pictures' panel shows 16:00 to 23:00 (racing 18:00 to 21:30) with every start still
 * ahead, two of them full. ?desk=1 or ?desk=race gives that data, at half past three.
 */
const deskNow = new Date(`${sampleToday}T15:30:00+02:00`);
const deskHours = {
  "1": { opens: "16:00", closes: "00:00" },
  race: { opens: "18:00", closes: "22:00" },
};

export const sampleTime = (desk: SampleOptions["desk"]) => (desk ? deskNow : sampleNow);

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
  /** What pressing Book gets back: signed out, unless said otherwise. */
  answer: z
    .enum([
      "sent",
      "found",
      /* A connection that drops: the call fails, never answers, or goes over the network, where
         a test can cut it. */
      "lost",
      "hang",
      "wire",
      "sign_in_needed",
      "too_many_requests",
      "unavailable",
      ...refusalReasons,
    ])
    .catch("sign_in_needed"),
  named: z
    .string()
    .catch("")
    .transform((text) => text.split(",").filter(Boolean)),
  /** What looking for an unanswered request finds. */
  find: z.enum(["found", "none"]).optional().catch(undefined),
  /** 0: the request's page can't be reached, as when the connection went after the answer. */
  reach: z.literal("0").optional().catch(undefined),
  /** The desktop pictures' data. */
  desk: z.enum(["1", "race"]).optional().catch(undefined),
});

type SampleOptions = z.infer<typeof sampleOptions>;

export function sampleSnapshot({ off, booked, desk }: SampleOptions): MapSnapshot {
  const now = sampleTime(desk);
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
  if (desk) busy.push(...fullTimes());
  return {
    readAt: now.toISOString(),
    liveAt: now.toISOString(),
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
      // Playing stations still show at 20:00 when the clock is set early.
      walkinBufferMinutes: desk ? 300 : 60,
      maxStations: 10,
      bookingEnabled: !off,
    },
    schedule: {
      hours: desk ? hours.map((row) => ({ ...row, ...deskHours[desk] })) : hours,
      closures: [],
      utcOffsetMinutes: null,
    },
  };
}

/** Every station is taken from seven to eight, and the racing seat from half past six. */
function fullTimes(): MapSnapshot["busy"] {
  return stations.map(({ id }) => {
    const [from, to] = id === "race-1" ? ["18:30", "19:30"] : ["19:00", "20:00"];
    return {
      id: `full ${id}`,
      stationId: id,
      from: isoOf(`${sampleToday}T${from}:00+02:00`),
      to: isoOf(`${sampleToday}T${to}:00+02:00`),
    };
  });
}
