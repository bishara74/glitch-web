import { useLocale, useTranslations } from "next-intl";
import { directionOf } from "@/i18n/locales";
import { canAdd } from "./choices";
import type { FloorMapProps } from "./FloorMap";
import { FurnitureDrawing } from "./FurnitureDrawing";
import { plates, stations, zones, type Zone } from "./geometry";
import { isLit, stationLook, zoneLook, zoneOf } from "./looks";
import { StationButton } from "./StationButton";
import { ZoneButton } from "./ZoneButton";

type MapProps = "states" | "clock" | "picked" | "filter" | "onStation" | "onZone";

/** The Tab key goes by number: 01 to 34, then P1 to P5, R1, and upstairs P6 and P7. */
const byNumber = stations.toSorted((a, b) => a.label.localeCompare(b.label, "en"));

interface PlateProps extends Pick<FloorMapProps, MapProps> {
  maxStations: number;
  floor: Zone["floor"];
  canPickZones: boolean;
  canPickStations: boolean;
  /** A zone the camera leaves out takes no focus. */
  isInView: (zone: Zone) => boolean;
}

/** One floor: its name, the furniture, then the zones and the stations on top. */
export function Plate(props: PlateProps) {
  const { floor, canPickZones, canPickStations, isInView, ...map } = props;
  const t = useTranslations("map");
  const direction = directionOf(useLocale());
  const { label, x, y, w, h } = plates[floor];
  const name = t(floor === 0 ? "floorGround" : "floorFirst");
  return (
    <>
      <p
        dir={direction}
        className="map-floor type-floor"
        style={{ left: label.x, top: label.y, width: w }}
      >
        {name}
      </p>
      <div
        role="group"
        aria-label={name}
        className="map-plate"
        style={{ left: x, top: y, width: w, height: h }}
      >
        <FurnitureDrawing floor={floor} />
        {/* What can't be booked is drawn without words; a screen reader hears it once. */}
        <p dir={direction} className="sr-only">
          {t(floor === 0 ? "cafe" : "corridor")}
        </p>
        {zones
          .filter((zone) => zone.floor === floor)
          .map((zone) => (
            <ZoneButton
              key={zone.id}
              zone={zone}
              look={zoneLook(zone, map.filter)}
              canPick={canPickZones}
              isInView={isInView(zone)}
              onPick={map.onZone}
            />
          ))}
        {byNumber
          .filter((station) => zoneOf(station).floor === floor)
          .map((station) => {
            const state = map.states[station.id];
            return (
              <StationButton
                key={station.id}
                station={station}
                state={state}
                clock={map.clock}
                look={stationLook(station, state, map.picked.includes(station.id), map.filter)}
                isReachable={canPickStations && isLit(zoneOf(station), map.filter)}
                canAdd={canAdd(map.picked, station.id, map.maxStations)}
                isFull={map.picked.length >= map.maxStations}
                onPick={map.onStation}
              />
            );
          })}
      </div>
    </>
  );
}
