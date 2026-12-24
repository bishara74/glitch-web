"use client";

import { roomyWidth, viewFor } from "@/features/map/camera";
import { FloorButtons } from "@/features/map/FloorButtons";
import { FloorMap, type FloorMapProps } from "@/features/map/FloorMap";
import type { Floor } from "@/features/map/choices";
import type { Zone } from "@/features/map/geometry";
import type { ReactNode } from "react";
import { useBoxSize } from "./useBoxSize";

interface BookMapProps extends Omit<FloorMapProps, "view" | "size"> {
  floor: Floor;
  onFloor: (floor: Zone["floor"] | null) => void;
  /** Stands in the other corner from the floor buttons. */
  dayButton: ReactNode;
}

/** The buttons take one row of 44px. The camera leaves that much room for them by itself. */
const oneRow = 44;

/**
 * The map in the room that is left for it, with its buttons over its foot. Where the buttons need
 * a second row, the map gives it to them.
 */
export function BookMap({ floor, onFloor, dayButton, ...map }: BookMapProps) {
  // The size on the design's phone, until the box is measured.
  const { ref: boxRef, size: box, isSettled } = useBoxSize({ w: 358, h: 498 });
  const { ref: controlsRef, size: controls } = useBoxSize({ w: 358, h: oneRow });
  const size = { w: box.w, h: box.h - Math.max(0, controls.h - oneRow) };
  const view = viewFor(map.filter, floor, size);
  return (
    <div ref={boxRef} data-map className="relative min-h-70 grow basis-0">
      <div
        className={`absolute inset-0 overflow-clip ${isSettled ? "" : "[&_.map-world]:transition-none"}`}
      >
        <FloorMap {...map} view={view} size={size} />
      </div>
      <div
        ref={controlsRef}
        className="pointer-events-none absolute inset-x-0 bottom-2 flex flex-wrap items-end justify-between gap-2 *:pointer-events-auto"
      >
        {size.w < roomyWidth && (
          <FloorButtons view={view} onFloor={onFloor} className="relative z-10" />
        )}
        <div className="ms-auto">{dayButton}</div>
      </div>
    </div>
  );
}
