import { cameraFor, type MapView, type Size } from "./camera";
import { world, zones, type StationId } from "./geometry";
import { isLit, type MapFilter } from "./looks";
import { Plate } from "./Plate";
import type { StationStates } from "./stationState";

export interface FloorMapProps {
  states: StationStates;
  /** The customer's own selection. */
  picked: readonly StationId[];
  filter: MapFilter;
  view: MapView;
  /** The window onto the map, in pixels. */
  size: Size;
}

/** From this width on, stations are large enough to press while the whole center shows. */
const roomyWidth = 600;

/** Always left to right, like the building. Its labels follow the language. */
export function FloorMap({ states, picked, filter, view, size }: FloorMapProps) {
  const lit = zones.filter((zone) => isLit(zone, filter));
  const { x, y, scale } = cameraFor(view, lit, size);
  const isOnLitZones = view === "lit" && lit.length > 0;
  return (
    <div
      dir="ltr"
      className="floor-map"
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
        }}
      >
        {([0, 1] as const).map((floor) => (
          <Plate
            key={floor}
            floor={floor}
            states={states}
            picked={picked}
            filter={filter}
            canPickZones={!isOnLitZones}
            canPickStations={isOnLitZones || size.w >= roomyWidth}
          />
        ))}
      </div>
    </div>
  );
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
