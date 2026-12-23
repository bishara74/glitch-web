import { addDays, type Day } from "@/i18n/format";
import { stations } from "./geometry";
import type { StationState, StationStates } from "./stationState";

/*
 * The data in the approved pictures (docs/design/README.md): Thursday 19 November, 20:00 to 22:00.
 * Only the first day has people playing. The days after it take turns between two lists.
 */

export const sampleToday: Day = "2026-11-19";

const booked = {
  today: ["03", "04", "09", "17", "18", "27", "P2"],
  odd: ["01", "02", "08", "15", "16", "29", "33", "P1", "P5", "P7"],
  even: ["05", "06", "13", "24", "25", "P3", "P6"],
};
const playingToday = ["11", "12", "26", "30", "P4", "P6"];

/** `day` counts from the first day: 0 to 6. `more` holds labels of stations to take as well. */
export function sampleStates(
  day: number,
  more: { booked: string[]; playing: string[] } = { booked: [], playing: [] },
): StationStates {
  const date = addDays(sampleToday, day);
  const taken = day === 0 ? booked.today : day % 2 ? booked.odd : booked.even;
  const stateOf = (label: string): StationState => {
    if (taken.includes(label) || more.booked.includes(label)) {
      return { kind: "booked", from: `${date}T20:00:00+02:00`, to: `${date}T22:00:00+02:00` };
    }
    if ((day === 0 && playingToday.includes(label)) || more.playing.includes(label)) {
      return { kind: "playing", until: `${date}T21:00:00+02:00` };
    }
    return { kind: "free" };
  };
  return Object.fromEntries(stations.map(({ id, label }) => [id, stateOf(label)])) as StationStates;
}
