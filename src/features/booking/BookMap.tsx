"use client";

import { roomyWidth, viewFor, type MapView, type Size } from "@/features/map/camera";
import { FloorButtons } from "@/features/map/FloorButtons";
import { FloorMap, type FloorMapProps } from "@/features/map/FloorMap";
import type { Floor } from "@/features/map/choices";
import { world, type Zone } from "@/features/map/geometry";
import type { CSSProperties, ReactNode } from "react";
import { useBoxSize } from "./useBoxSize";

interface BookMapProps extends Omit<FloorMapProps, "view" | "size"> {
  floor: Floor;
  onFloor: (floor: Zone["floor"] | null) => void;
  /** Stands in the other corner from the floor buttons. */
  dayButton: ReactNode;
}

/** The buttons take one row of 44px. The camera leaves that much room for them by itself. */
const oneRow = 44;

/** For the drawing before the first measure, in map.css. */
const worldSize = { "--world-w": `${world.w}px`, "--world-h": `${world.h}px` } as CSSProperties;

/**
 * How much of the box the camera gets. A floor or a lit zone already stays clear of one row. The
 * whole center does not, so where it would reach the buttons it gets only what lies above them.
 */
function mapHeight(view: MapView, { w, h }: Size, buttons: number): number {
  if (view === "center" && buttons > 0) {
    const drawn = world.h * Math.min(w / world.w, h / world.h);
    const clear = h - buttons - 8;
    if ((h + drawn) / 2 > clear) return clear;
  }
  return h - Math.max(0, buttons - oneRow);
}

/**
 * The map in the room that is left for it, with its buttons over its foot. Where the buttons need
 * a second row, the map gives it to them.
 */
export function BookMap({ floor, onFloor, dayButton, ...map }: BookMapProps) {
  // The size on the design's phone, until the box is measured.
  const { ref: boxRef, size: box, isMeasured, isSettled } = useBoxSize({ w: 358, h: 498 });
  const { ref: controlsRef, size: controls } = useBoxSize({ w: 358, h: oneRow });
  const view = viewFor(map.filter, floor, box);
  const size = { w: box.w, h: mapHeight(view, box, controls.h) };
  return (
    <div
      ref={boxRef}
      data-map
      className="@container relative min-h-70 grow basis-0 sm:min-h-148 lg:h-135 lg:min-h-135 lg:w-170 lg:max-w-full lg:grow-0 lg:basis-auto"
    >
      {/* From a tablet's width the map is drawn 540px tall, the day button under it, so that browser zoom enlarges it. */}
      {/* The last pixel is left to the line along the top of the bar below. */}
      <div
        className={`absolute inset-0 overflow-clip [clip-path:inset(0_0_1px_0)] lg:[clip-path:none] ${isMeasured ? "" : "map-unmeasured"} ${isSettled ? "" : "[&_.map-world]:transition-none"}`}
        style={worldSize}
      >
        <FloorMap {...map} view={view} size={size} />
      </div>
      <div
        ref={controlsRef}
        className="pointer-events-none absolute inset-x-0 bottom-2 flex flex-wrap items-end justify-between gap-2 *:pointer-events-auto"
      >
        {size.w < roomyWidth && (
          <FloorButtons
            view={view}
            onFloor={onFloor}
            className="relative z-10 @min-[600px]:hidden"
          />
        )}
        <div className="ms-auto lg:hidden">{dayButton}</div>
      </div>
    </div>
  );
}
