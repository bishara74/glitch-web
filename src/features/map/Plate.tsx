import { useLocale, useTranslations } from "next-intl";
import { directionOf } from "@/i18n/locales";
import { canAdd } from "./choices";
import type { FloorMapProps } from "./FloorMap";
import { FurnitureDrawing } from "./FurnitureDrawing";
import { plates, stations, zones, type Zone } from "./geometry";
import { isLit, stationLook, zoneLook, zoneOf } from "./looks";
import { StationButton } from "./StationButton";
import { ZoneButton } from "./ZoneButton";

type MapProps = "states" | "picked" | "filter" | "onStation" | "onZone";

interface PlateProps extends Pick<FloorMapProps, MapProps> {
  maxStations: number;
  floor: Zone["floor"];
  canPickZones: boolean;
  canPickStations: boolean;
}

/** One floor: its name, the furniture, then the zones and the stations on top. */
export function Plate({ floor, canPickZones, canPickStations, ...map }: PlateProps) {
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
        {zones
          .filter((zone) => zone.floor === floor)
          .map((zone) => (
            <ZoneButton
              key={zone.id}
              zone={zone}
              look={zoneLook(zone, map.filter)}
              canPick={canPickZones}
              onPick={map.onZone}
            />
          ))}
        {stations
          .filter((station) => zoneOf(station).floor === floor)
          .map((station) => {
            const state = map.states[station.id];
            return (
              <StationButton
                key={station.id}
                station={station}
                state={state}
                look={stationLook(station, state, map.picked.includes(station.id), map.filter)}
                isReachable={canPickStations && isLit(zoneOf(station), map.filter)}
                canAdd={canAdd(map.picked, station.id, map.maxStations)}
                onPick={map.onStation}
              />
            );
          })}
      </div>
    </>
  );
}
