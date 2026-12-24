import { stations, type StationId, type Zone } from "./geometry";
import { isLit, zoneOf, type MapFilter } from "./looks";

/*
 * What a press changes, as in docs/design/Main-phone.dc.html and Desktop.dc.html. Pure: the address
 * keeps the result (address.ts).
 */

/** `max_stations_per_booking` in supabase/seed.sql. */
export const defaultMaxStations = 10;

/**
 * 0 or 1 shows that floor and "all" the whole center, both with the filters still lit.
 * null leaves the camera to the filters.
 */
export type Floor = Zone["floor"] | "all" | null;

export interface MapState extends MapFilter {
  floor: Floor;
  /** In the order they were picked. */
  picked: readonly StationId[];
}

export function deviceOf(id: StationId): Zone["device"] | undefined {
  const station = stations.find((each) => each.id === id);
  return station && zoneOf(station).device;
}

/** The racing seat stands for a choice of its own: pressing it turns the Racing filter on. */
const startsRacing = (id: StationId) => deviceOf(id) === "race";

/** One device type a booking, and no more stations than it may hold. */
export function canAdd(picked: readonly StationId[], id: StationId, max: number): boolean {
  if (startsRacing(id)) return true;
  return picked.length < max && picked.every((other) => deviceOf(other) === deviceOf(id));
}

/** A change of filter starts the selection afresh and moves the camera back to the lit zones. */
const afresh = { picked: [], floor: null } as const;

export function pressDevice(state: MapState, device: MapFilter["device"]): MapState {
  return { ...afresh, device, tier: device === "race" ? null : state.tier };
}

/** Regular and VIP cannot be pressed while Racing is on. */
export function pressTier(state: MapState, tier: MapFilter["tier"]): MapState {
  return state.device === "race" ? state : { ...afresh, device: state.device, tier };
}

export function pressZone({ device, tier }: Pick<Zone, "device" | "tier">): MapState {
  return { ...afresh, device, tier: device === "race" ? null : tier };
}

/** null is "Whole center". The filters stay as they are. */
export function pressFloor(state: MapState, floor: Zone["floor"] | null): MapState {
  const isFiltered = state.device !== null || state.tier !== null;
  return { ...state, floor: floor ?? (isFiltered ? "all" : null) };
}

/** Takes these out of the selection, such as stations that others booked meanwhile. */
export function dropStations(state: MapState, ids: readonly StationId[]): MapState {
  return { ...state, picked: state.picked.filter((id) => !ids.includes(id)) };
}

/** For a station the map lets be pressed: a free one, or one already picked. */
export function pressStation(state: MapState, id: StationId, max: number): MapState {
  if (startsRacing(id) && state.device !== "race") {
    return { device: "race", tier: null, floor: state.floor, picked: [id] };
  }
  if (state.picked.includes(id)) {
    return { ...state, picked: state.picked.filter((other) => other !== id) };
  }
  return canAdd(state.picked, id, max) ? { ...state, picked: [...state.picked, id] } : state;
}

/** Drops what the app itself could never have picked together, such as from a typed address. */
export function allowedPicks(
  ids: readonly StationId[],
  filter: MapFilter,
  max: number,
): StationId[] {
  const isFiltered = filter.device !== null || filter.tier !== null;
  return ids.reduce<StationId[]>((picked, id) => {
    const station = stations.find((each) => each.id === id);
    const fits = station && (!isFiltered || isLit(zoneOf(station), filter));
    if (!fits || picked.includes(id) || picked.length >= max) return picked;
    return picked.every((other) => deviceOf(other) === deviceOf(id)) ? [...picked, id] : picked;
  }, []);
}
