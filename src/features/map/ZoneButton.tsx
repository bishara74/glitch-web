import { useLocale, useTranslations } from "next-intl";
import { directionOf } from "@/i18n/locales";
import { bracketPath, type Zone } from "./geometry";
import type { ZoneLook } from "./looks";

interface ZoneButtonProps {
  zone: Zone;
  look: ZoneLook;
  /** Not while the camera is on the lit zones: there the stations are pressed. */
  canPick: boolean;
  onPick?: (zone: Zone) => void;
}

export function ZoneButton({ zone, look, canPick, onPick }: ZoneButtonProps) {
  const t = useTranslations("map");
  const direction = directionOf(useLocale());
  const { id, x, y, w, h } = zone;
  const name = t(`zoneNames.${id}`);
  return (
    <button
      type="button"
      disabled={!canPick}
      onClick={onPick && (() => onPick(zone))}
      aria-label={t("showZone", { zone: name })}
      className="map-zone"
      data-look={look}
      style={{ left: x, top: y, width: w, height: h }}
    >
      <span dir={direction} className="map-zone-name type-zone">
        {name}
      </span>
      {look === "spotlit" && (
        <svg width={w} height={h} aria-hidden="true" className="map-brackets">
          <path d={bracketPath(zone)} fill="none" strokeWidth="3" />
        </svg>
      )}
      {look === "lit" && (
        <span aria-hidden="true" className="map-bars" data-zone={id}>
          <span style={{ width: 16 }} />
          <span style={{ width: 10 }} />
          <span style={{ width: 22 }} />
        </span>
      )}
    </button>
  );
}
