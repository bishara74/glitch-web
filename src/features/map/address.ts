import * as z from "zod/mini";
import { allowedPicks, deviceOf, type MapState } from "./choices";
import type { MapFilter } from "./looks";
import { stationByLabel, stations, type StationId } from "./geometry";

/*
 * The map's part of the address: ?d=pc&t=vip&s=20,21&floor=1. Every other parameter is left alone.
 * The first of a repeated one counts, and anything unreadable counts as not given.
 */

const oneOf = <const Values extends [string, ...string[]]>(values: Values) =>
  z.catch(z.nullable(z.enum(values)), null);

const schema = z.object({
  d: oneOf(["pc", "ps5", "race"]),
  t: oneOf(["regular", "vip"]),
  /** Labels: 20,21 or P1 or R1. */
  s: z.catch(z.string(), ""),
  floor: oneOf(["0", "1", "all"]),
});

export function readMapState(query: URLSearchParams, maxStations: number): MapState {
  const read = schema.parse(
    Object.fromEntries(["d", "t", "s", "floor"].map((key) => [key, query.get(key)])),
  );
  const filter: MapFilter = { device: read.d, tier: read.d === "race" ? null : read.t };
  const ids = read.s.split(",").flatMap((label) => stationByLabel(label)?.id ?? []);
  const picked = allowedPicks(ids, filter, maxStations);
  // The racing seat in a typed address stands for the Racing filter, as when it is pressed.
  if (filter.device === null && filter.tier === null && picked[0] !== undefined) {
    if (deviceOf(picked[0]) === "race") filter.device = "race";
  }
  const isFiltered = filter.device !== null || filter.tier !== null;
  return {
    ...filter,
    floor: read.floor === "0" ? 0 : read.floor === "1" ? 1 : isFiltered ? read.floor : null,
    picked,
  };
}

const labelOf = (id: StationId) => stations.find((station) => station.id === id)?.label;

/** The query of `search` with the map's part replaced, "?" included when there is any. */
export function writeMapState(search: string, state: MapState): string {
  const query = new URLSearchParams(search);
  const values = {
    d: state.device,
    t: state.tier,
    s: state.picked.map(labelOf).join(","),
    floor: state.floor,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value === null || value === "") query.delete(key);
    else query.set(key, String(value));
  }
  // Commas and colons may stand as they are in a query, and read better: s=20,21 and at=20:00.
  const text = query.toString().replaceAll("%2C", ",").replaceAll("%3A", ":");
  return text && `?${text}`;
}
