import { zones, type Station, type Zone } from "./geometry";
import type { StationState } from "./stationState";

/* What a zone and a station look like. src/styles/map.css gives each look its colours. */

export interface MapFilter {
  device: Zone["device"] | null;
  tier: Zone["tier"] | null;
}

export function isLit(zone: Zone, { device, tier }: MapFilter): boolean {
  return (
    (device !== null || tier !== null) &&
    (device === null || zone.device === device) &&
    (tier === null || zone.tier === tier)
  );
}

/** Spotlit is the stronger light of the VIP filter, with brackets instead of the glitch bars. */
export type ZoneLook = "idle" | "lit" | "spotlit" | "dimmed";

export function zoneLook(zone: Zone, filter: MapFilter): ZoneLook {
  if (isLit(zone, filter)) return filter.tier === "vip" ? "spotlit" : "lit";
  return filter.device === null && filter.tier === null ? "idle" : "dimmed";
}

export type Paint = StationState["kind"] | "picked";

export interface StationLook {
  paint: Paint;
  isDimmed: boolean;
  hasAmberScreen: boolean;
  /** The light from the screen to the seat. */
  beam: "soft" | "strong" | null;
  isGlowing: boolean;
  /** A lit VIP screen comes on after those before it in its room. Null: nothing to power on. */
  powerDelayMs: number | null;
  /** An occupied VIP room says in its middle until when. */
  hasTag: boolean;
}

/** From one screen of a VIP room to the next. */
const powerStepMs = 55;

/** A station that others took meanwhile shows as taken, even when it is in the selection. */
export function stationLook(
  station: Station,
  state: StationState,
  isPicked: boolean,
  filter: MapFilter,
): StationLook {
  const zone = zoneOf(station);
  const paint = isPicked && state.kind === "free" ? "picked" : state.kind;
  const isOpen = paint === "free" || paint === "picked";
  const isRoom = zone.device === "ps5" && zone.tier === "vip";
  const isVipPc = zone.device === "pc" && zone.tier === "vip";
  // The rooms' TVs come on whatever their state, the VIP PCs' screens only where one can sit.
  const isPoweredOn = zone.tier === "vip" && isLit(zone, filter) && (isRoom || isOpen);
  return {
    paint,
    isDimmed: zoneLook(zone, filter) === "dimmed",
    hasAmberScreen: isPoweredOn || paint === "picked",
    beam: paint !== "picked" ? null : isVipPc ? "strong" : "soft",
    isGlowing: paint === "picked" && isVipPc,
    powerDelayMs: isPoweredOn ? station.powerOrder * powerStepMs : null,
    hasTag: isRoom && !isOpen,
  };
}

const zonesById = Object.fromEntries(zones.map((zone) => [zone.id, zone])) as Record<
  Zone["id"],
  Zone
>;

export function zoneOf(station: Station): Zone {
  return zonesById[station.zone];
}
