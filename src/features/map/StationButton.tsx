import { useId, type CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatTime } from "@/i18n/format";
import { directionOf } from "@/i18n/locales";
import type { Clock } from "@/lib/time";
import type { Station, StationId } from "./geometry";
import type { Paint, StationLook } from "./looks";
import { StationDrawing } from "./StationDrawing";
import type { StationState } from "./stationState";

interface StationButtonProps {
  station: Station;
  state: StationState;
  clock?: Clock;
  look: StationLook;
  /** In a lit zone, and large enough on the screen to press. */
  isReachable: boolean;
  /** A free one may join the selection. A picked one can always leave it. */
  canAdd: boolean;
  /** The selection holds as many stations as a booking may. */
  isFull: boolean;
  onPick?: (id: StationId) => void;
}

const stateKeys = {
  free: "stateFree",
  booked: "stateBooked",
  playing: "statePlaying",
  picked: "statePicked",
} as const satisfies Record<Paint, string>;

export function StationButton(props: StationButtonProps) {
  const { station, state, look, isReachable, canAdd, isFull, onPick } = props;
  const t = useTranslations("map");
  const direction = directionOf(useLocale());
  const tag = useTag(state, props.clock);
  const { label, zone, x, y, glyph } = station;
  const { paint } = look;
  const isOpen = paint === "free" || paint === "picked";
  const canPick = isReachable && (paint === "picked" || (paint === "free" && canAdd));
  // A taken one says so in its name. An open one that can't be pressed says why.
  const whyId = useId();
  const why =
    !isOpen || canPick
      ? null
      : !isReachable
        ? t("whyZone", { zone: t(`zoneNames.${zone}`) })
        : t(isFull ? "whyFull" : "whyDevice");
  return (
    <>
      <button
        type="button"
        aria-disabled={canPick ? undefined : true}
        tabIndex={canPick ? 0 : -1}
        aria-describedby={why ? whyId : undefined}
        onClick={canPick && onPick ? () => onPick(station.id) : undefined}
        aria-pressed={paint === "picked"}
        aria-label={t("station", {
          number: label,
          zone: zone === "racing" ? t("racingLong") : t(`zoneNames.${zone}`),
          state: look.hasTag ? tag : t(stateKeys[paint]),
        })}
        className="map-station"
        data-paint={paint}
        data-dimmed={look.isDimmed || undefined}
        data-amber-screen={look.hasAmberScreen || undefined}
        data-glowing={look.isGlowing || undefined}
        data-powered={look.powerDelayMs !== null || undefined}
        data-reachable={isReachable || undefined}
        style={{
          left: x,
          top: y,
          width: glyph.w,
          height: glyph.h,
          ...powerDelay(look.powerDelayMs),
        }}
      >
        <StationDrawing glyph={glyph} beam={look.beam} isHatched={paint === "booked"} />
        <span
          className={`map-number ${glyph.room ? "type-number-map-lg" : "type-number-map"}`}
          style={{ left: glyph.number.x, top: glyph.number.y }}
        >
          {label}
        </span>
      </button>
      {why && (
        <span id={whyId} hidden>
          {why}
        </span>
      )}
      {/* Beside the button: inside, its words would count as the button's visible label. */}
      {look.hasTag && glyph.room && (
        <span
          dir={direction}
          aria-hidden="true"
          className="map-tag type-status"
          data-paint={paint}
          data-dimmed={look.isDimmed || undefined}
          style={{ left: x + glyph.room.statusTag.x, top: y + glyph.room.statusTag.y }}
        >
          <span className="map-tag-dot" />
          {tag}
        </span>
      )}
    </>
  );
}

function powerDelay(ms: number | null): CSSProperties {
  return ms === null ? {} : ({ "--power-delay": `${ms}ms` } as CSSProperties);
}

/** "Playing · free at 21:00", or only what is known. */
function useTag(state: StationState, clock?: Clock): string {
  const t = useTranslations("map");
  if (state.kind === "playing" && state.until) {
    return t("statePlayingUntil", { time: formatTime(new Date(state.until), clock) });
  }
  if (state.kind === "booked" && state.from && state.to) {
    // Not formatTimeRange: in Arabic the design lets the range run with the sentence.
    const [from, to] = [state.from, state.to].map((time) => formatTime(new Date(time), clock));
    return t("stateBookedAt", { range: `${from}–${to}` });
  }
  return t(state.kind === "playing" ? "tagPlaying" : "tagBooked");
}
