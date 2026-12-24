import { stations, type StationId } from "@/features/map/geometry";
import { isLit, zoneOf, type MapFilter } from "@/features/map/looks";
import type { MapSnapshot } from "@/features/map/snapshot";
import type { StationState, StationStates } from "@/features/map/stationState";
import type { BookingWindow } from "./slots";

const minute = 60_000;

/** The table of section 5.2: what each station looks like for this window. */
export function stationStates(
  snapshot: MapSnapshot,
  window: BookingWindow,
  now: Date,
): StationStates {
  const start = window.start.getTime();
  const end = window.end.getTime();
  const startsSoon = start - now.getTime() <= snapshot.rules.walkinBufferMinutes * minute;

  const closed = new Set<StationId>(snapshot.closedStations);
  // Of several ranges in the window, the one that begins first is shown.
  const booked = new Map<StationId, MapSnapshot["busy"][number]>();
  for (const range of snapshot.busy) {
    // A range that ends when the window starts, or starts when it ends, only touches it.
    if (Date.parse(range.from) >= end || Date.parse(range.to) <= start) continue;
    const other = booked.get(range.stationId);
    if (!other || Date.parse(range.from) < Date.parse(other.from)) {
      booked.set(range.stationId, range);
    }
  }

  function stateOf(id: StationId): StationState {
    const live = snapshot.live[id];
    if (closed.has(id) || live?.state === "offline")
      return { kind: "booked", from: null, to: null };

    const range = booked.get(id);
    if (range) return { kind: "booked", from: range.from, to: range.to };

    if (startsSoon && live?.state === "playing") {
      const until = live.busyUntil;
      if (until === null || Date.parse(until) > start) return { kind: "playing", until };
    }
    return { kind: "free" };
  }

  return Object.fromEntries(stations.map(({ id }) => [id, stateOf(id)])) as StationStates;
}

/**
 * Section 5.2, "Nothing free": a filter lights zones and none of their stations is free in the
 * window the states are of. With no filter no zone is lit, so there is nothing to say.
 */
export function isNothingFree(states: StationStates, filter: MapFilter): boolean {
  if (filter.device === null && filter.tier === null) return false;
  return !stations.some(
    (station) => isLit(zoneOf(station), filter) && states[station.id].kind === "free",
  );
}
