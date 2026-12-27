"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { readMapState, writeMapState } from "./address";
import {
  defaultMaxStations,
  dropStations,
  pressDevice,
  pressFloor,
  pressStation,
  pressTier,
  pressZone,
  type MapState,
} from "./choices";
import type { StationId, Zone } from "./geometry";
import type { MapFilter } from "./looks";

/**
 * The filters, the floor and the selection of a booking page, kept in its address. A change
 * replaces the history entry, so Back leaves the page, and asks the server for nothing.
 * The component that calls it needs a <Suspense> above it.
 */
export function useMapView({ maxStations = defaultMaxStations } = {}) {
  const search = useSearchParams().toString();
  const state = useMemo(
    () => readMapState(new URLSearchParams(search), maxStations),
    [search, maxStations],
  );

  const change = useCallback(
    (press: (now: MapState) => MapState) => {
      // Read from the address itself: a second press can come before React has drawn the first.
      const { pathname, search, hash } = window.location;
      const next = press(readMapState(new URLSearchParams(search), maxStations));
      window.history.replaceState(null, "", `${pathname}${writeMapState(search, next)}${hash}`);
    },
    [maxStations],
  );

  /**
   * Takes the selection out of the address for whoever comes back to it, and leaves the page as it
   * is: handing Next.js its own history state keeps the router out of it.
   */
  const forget = useCallback(() => {
    const { pathname, search, hash } = window.location;
    const now = readMapState(new URLSearchParams(search), maxStations);
    const next = writeMapState(search, dropStations(now, now.picked));
    window.history.replaceState(window.history.state, "", `${pathname}${next}${hash}`);
  }, [maxStations]);

  const actions = useMemo(
    () => ({
      pressDevice: (device: MapFilter["device"]) => change((now) => pressDevice(now, device)),
      pressTier: (tier: MapFilter["tier"]) => change((now) => pressTier(now, tier)),
      pressZone: (zone: Zone) => change(() => pressZone(zone)),
      pressFloor: (floor: Zone["floor"] | null) => change((now) => pressFloor(now, floor)),
      pressStation: (id: StationId) => change((now) => pressStation(now, id, maxStations)),
      drop: (ids: readonly StationId[]) => change((now) => dropStations(now, ids)),
    }),
    [change, maxStations],
  );

  return { ...state, maxStations, ...actions, forget };
}
