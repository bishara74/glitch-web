"use client";

import { viewFor, roomyWidth, type Size } from "@/features/map/camera";
import { FloorButtons } from "@/features/map/FloorButtons";
import { FloorMap } from "@/features/map/FloorMap";
import { MapFilters } from "@/features/map/MapFilters";
import type { StationStates } from "@/features/map/stationState";
import { useMapView } from "@/features/map/useMapView";

interface MapDemoProps {
  states: StationStates;
  size: Size;
  isBare: boolean;
}

/** The map with its filters and floor buttons, put together as a booking page will. */
export function MapDemo({ states, size, isBare }: MapDemoProps) {
  const map = useMapView();
  // As on the approved screens: the phone moves to the lit zones, the desktop stays, on a card.
  const isDesktop = size.w >= roomyWidth;
  const view = viewFor(map, map.floor, size);
  return (
    <div className="grid w-max gap-4 p-4">
      {!isBare && (
        <div className="w-max" style={{ width: isDesktop ? undefined : size.w }}>
          <MapFilters
            device={map.device}
            tier={map.tier}
            onDevice={map.pressDevice}
            onTier={map.pressTier}
          />
        </div>
      )}
      <div className={isDesktop ? "w-max bg-surface p-4" : ""}>
        <div data-map className="relative" style={{ width: size.w }}>
          <FloorMap
            states={states}
            picked={map.picked}
            filter={map}
            view={view}
            size={size}
            maxStations={map.maxStations}
            onStation={map.pressStation}
            onZone={map.pressZone}
          />
          {!isBare && !isDesktop && <FloorButtons view={view} onFloor={map.pressFloor} />}
        </div>
      </div>
    </div>
  );
}
