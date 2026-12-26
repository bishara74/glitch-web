"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import type { CSSProperties } from "react";
import type { Clock } from "@/lib/time";
import { cameraFor, isInView, roomyWidth, type MapView, type Size } from "./camera";
import { defaultMaxStations } from "./choices";
import { world, zones, type StationId, type Zone } from "./geometry";
import { isLit, type MapFilter } from "./looks";
import { Plate } from "./Plate";
import type { StationStates } from "./stationState";

export interface FloorMapProps {
  states: StationStates;
  /** The center's clock, for the times on the rooms' tags. Without it, the zone data's. */
  clock?: Clock;
  /** The customer's own selection. */
  picked: readonly StationId[];
  filter: MapFilter;
  view: MapView;
  /** The window onto the map, in pixels. */
  size: Size;
  /** How many stations one booking may hold. */
  maxStations?: number;
  onStation?: (id: StationId) => void;
  onZone?: (zone: Zone) => void;
}

/** Always left to right, like the building. Its labels follow the language. */
export function FloorMap({ view, size, ...map }: FloorMapProps) {
  const { filter, maxStations = defaultMaxStations } = map;
  const lit = zones.filter((zone) => isLit(zone, filter));
  const camera = cameraFor(view, lit, size);
  const { x, y, scale } = camera;
  const isOnLitZones = view === "lit" && lit.length > 0;
  const root = useRef<HTMLDivElement>(null);
  useFocusOnStations(root, isOnLitZones);
  return (
    <div
      ref={root}
      dir="ltr"
      className="floor-map"
      data-view={view}
      data-tier={filter.tier ?? undefined}
      style={{ width: size.w, height: size.h }}
    >
      <HatchPattern />
      <div
        className="map-world"
        style={{
          width: world.w,
          height: world.h,
          transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(4)})`,
          // For the focus ring, which keeps its size on the screen.
          ...({ "--map-scale": scale.toFixed(4) } as CSSProperties),
        }}
      >
        {([0, 1] as const).map((floor) => (
          <Plate
            key={floor}
            floor={floor}
            {...map}
            maxStations={maxStations}
            canPickZones={!isOnLitZones}
            isInView={(zone) => isInView(zone, camera, size)}
            canPickStations={isOnLitZones || size.w >= roomyWidth}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * A pressed zone switches itself off when the camera moves in. A keyboard that was on it goes to
 * the first station that can be pressed.
 */
function useFocusOnStations(root: RefObject<HTMLElement | null>, isOnLitZones: boolean) {
  useLayoutEffect(() => {
    const held = document.activeElement;
    if (
      !isOnLitZones ||
      !held?.matches('.map-zone[aria-disabled="true"]') ||
      !root.current?.contains(held)
    ) {
      return;
    }
    root.current
      .querySelector<HTMLElement>(".map-station:not([aria-disabled])")
      ?.focus({ preventScroll: true });
  }, [root, isOnLitZones]);
}

/** The stripes of a booked seat. */
function HatchPattern() {
  return (
    <svg width="0" height="0" aria-hidden="true" className="absolute">
      <defs>
        <pattern
          id="map-hatch"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="6" height="6" className="fill-surface" />
          <rect width="2" height="6" className="fill-(--map-furniture)" />
        </pattern>
      </defs>
    </svg>
  );
}
