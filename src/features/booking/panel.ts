import { stations, zones, type StationId, type Zone, type ZoneId } from "@/features/map/geometry";
import { zoneOf, type MapFilter } from "@/features/map/looks";
import type { MapSnapshot, ZonePrice } from "@/features/map/snapshot";

/* The zone and the price the panel names, as in docs/design/Desktop.dc.html. Pure. */

export type ZoneName =
  | "none"
  | "pc"
  | "ps5"
  | "regular"
  | "vip"
  | "pcRegular"
  | "pcVip"
  | "ps5Regular"
  | "ps5Vip"
  | "vip1"
  | "vip2"
  | "racing";

const ofZone: Record<ZoneId, ZoneName> = {
  "pc-regular": "pcRegular",
  "pc-vip-1": "vip1",
  "pc-vip-2": "vip2",
  "ps5-regular": "ps5Regular",
  "ps5-vip-1": "ps5Vip",
  "ps5-vip-2": "ps5Vip",
  racing: "racing",
};

function byKind(device: Zone["device"] | null, tier: Zone["tier"] | null): ZoneName {
  if (device === "race") return "racing";
  if (device && tier) return `${device}${tier === "vip" ? "Vip" : "Regular"}`;
  return device ?? tier ?? "none";
}

const zonesOf = (ids: readonly StationId[]): Zone[] =>
  ids.flatMap((id) => {
    const station = stations.find((each) => each.id === id);
    return station ? [zoneOf(station)] : [];
  });

/** What is common to all of them, or null. */
function shared<T>(values: readonly T[]): T | null {
  return values.every((value) => value === values[0]) ? (values[0] ?? null) : null;
}

export function zoneName(picks: readonly StationId[], filter: MapFilter): ZoneName {
  const picked = zonesOf(picks);
  if (picked.length === 0) return byKind(filter.device, filter.tier);
  const one = shared(picked.map(({ id }) => ofZone[id]));
  if (one) return one;
  return byKind(shared(picked.map(({ device }) => device)), shared(picked.map(({ tier }) => tier)));
}

/**
 * The prices that apply: those of the picked zones, else of the filtered one. One entry per amount,
 * the cheapest first; none while the filter does not tell the price.
 */
export function pricesFor(
  prices: MapSnapshot["prices"],
  picks: readonly StationId[],
  filter: MapFilter,
): ZonePrice[] {
  const isExact = filter.device === "race" || (filter.device !== null && filter.tier !== null);
  const asked =
    picks.length > 0
      ? zonesOf(picks)
      : isExact
        ? zones.filter(
            (zone) =>
              zone.device === filter.device && (filter.tier === null || zone.tier === filter.tier),
          )
        : [];
  const found = new Map(asked.map(({ id }) => [prices[id].ils, prices[id]]));
  return [...found.values()].sort((a, b) => a.ils - b.ils);
}

/** How many times the price is charged for a booking of this length. */
export const unitsIn = (minutes: number, { unit }: ZonePrice): number =>
  minutes / (unit === "person-hour" ? 60 : 30);
